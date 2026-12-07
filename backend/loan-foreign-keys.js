const relationships = [
  { table: 'barang', column: 'kategori_id', parent: 'kategori', name: 'fk_barang_kategori', onDelete: 'SET NULL' },
  { table: 'peminjaman', column: 'peminjam_id', parent: 'users', name: 'fk_peminjaman_peminjam', onDelete: 'RESTRICT' },
  { table: 'peminjaman', column: 'approver_id', parent: 'users', name: 'fk_peminjaman_approver', onDelete: 'RESTRICT' },
  { table: 'peminjaman_items', column: 'barang_id', parent: 'barang', name: 'fk_items_barang', onDelete: 'RESTRICT' },
];

const lockName = "SHA2(CONCAT(DATABASE(), '.sipinjam.loan-foreign-keys'), 256)";

function relationshipLabel({ table, column, parent }) {
  return `${table}.${column} → ${parent}.id`;
}

async function checkForOrphans(db) {
  const orphanCounts = [];
  for (const relationship of relationships) {
    const { table, column, parent } = relationship;
    const label = relationshipLabel(relationship);
    try {
      const [[{ total }]] = await db.query(
        `SELECT COUNT(*) AS total FROM ?? AS child
          LEFT JOIN ?? AS parent ON child.?? = parent.id
          WHERE child.?? IS NOT NULL AND parent.id IS NULL`,
        [table, parent, column, column],
      );
      if (Number(total) > 0) orphanCounts.push(`${label} (${total} baris)`);
    } catch (error) {
      throw new Error(`Tidak dapat memeriksa referensi ${label}. Periksa definisi kedua kolom. ${error.message}`, { cause: error });
    }
  }
  if (orphanCounts.length) {
    throw new Error(`Migrasi foreign key peminjaman dihentikan karena ada referensi tanpa induk: ${orphanCounts.join(', ')}. Perbaiki referensi tersebut sebelum menjalankan ulang migrasi.`);
  }
}

async function readForeignKeys(db) {
  const [keys] = await db.query(`
    SELECT k.CONSTRAINT_NAME AS name, k.TABLE_NAME AS childTable, k.COLUMN_NAME AS childColumn,
      k.REFERENCED_TABLE_NAME AS parentTable, k.REFERENCED_COLUMN_NAME AS parentColumn,
      k.REFERENCED_TABLE_SCHEMA = DATABASE() AS isLocal,
      r.DELETE_RULE AS deleteRule, r.UPDATE_RULE AS updateRule,
      COUNT(*) OVER (PARTITION BY k.TABLE_NAME, k.CONSTRAINT_NAME) AS columnCount
    FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE k
    JOIN INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
      AND r.TABLE_NAME = k.TABLE_NAME AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
    WHERE k.CONSTRAINT_SCHEMA = DATABASE()
  `);
  return keys;
}

function isRestrictive(rule) {
  return rule === 'RESTRICT' || rule === 'NO ACTION';
}

function matchesRules(key, { onDelete }) {
  const deleteMatches = onDelete === 'RESTRICT' ? isRestrictive(key.deleteRule) : key.deleteRule === onDelete;
  return deleteMatches && isRestrictive(key.updateRule);
}

function planRepair(relationship, keys) {
  const { name, table, column, parent } = relationship;
  const matching = keys.filter(key => key.childTable === table && key.childColumn === column &&
    key.parentTable === parent && key.parentColumn === 'id' && key.isLocal && Number(key.columnCount) === 1);
  const canonical = keys.find(key => key.name.toLowerCase() === name);
  if (canonical && !matching.includes(canonical)) {
    throw new Error(`Nama foreign key ${name} sudah digunakan untuk relasi lain. Periksa definisinya sebelum menjalankan ulang migrasi.`);
  }

  const replaceCanonical = canonical && !matchesRules(canonical, relationship);
  const stagingName = `${name}_migration`;
  const staging = keys.find(key => key.name.toLowerCase() === stagingName);
  if (replaceCanonical && staging && (!matching.includes(staging) || !matchesRules(staging, relationship))) {
    throw new Error(`Nama foreign key sementara ${stagingName} sudah digunakan dengan definisi yang berbeda. Periksa definisinya sebelum menjalankan ulang migrasi.`);
  }
  return { relationship, canonical, replaceCanonical, stagingName, staging, obsolete: matching.filter(key => key !== canonical) };
}

async function addForeignKey(db, { table, column, parent, onDelete }, name) {
  await db.query(`ALTER TABLE ?? ADD CONSTRAINT ?? FOREIGN KEY (??) REFERENCES ?? (id) ON DELETE ${onDelete}`,
    [table, name, column, parent]);
}

async function repairForeignKey(db, { relationship, canonical, replaceCanonical, stagingName, staging, obsolete }) {
  const { table, name } = relationship;
  const obsoleteNames = obsolete.map(key => key.name);
  if (replaceCanonical) {
    // MySQL cannot combine a validated ADD with DROP. Keep a valid key while replacing this name.
    if (!staging) {
      await addForeignKey(db, relationship, stagingName);
      obsoleteNames.push(stagingName);
    }
    await db.query('ALTER TABLE ?? DROP FOREIGN KEY ??', [table, canonical.name]);
  }
  if (!canonical || replaceCanonical) await addForeignKey(db, relationship, name);
  if (obsoleteNames.length) {
    await db.query(`ALTER TABLE ?? ${obsoleteNames.map(() => 'DROP FOREIGN KEY ??').join(', ')}`, [table, ...obsoleteNames]);
  }
}

export async function ensureLoanForeignKeys(db) {
  const [[{ acquired }]] = await db.query(`SELECT GET_LOCK(${lockName}, 30) AS acquired`);
  if (Number(acquired) !== 1) {
    throw new Error('Tidak dapat mengunci migrasi foreign key peminjaman. Pilih basis data tujuan dan jalankan ulang setelah migrasi lain selesai.');
  }
  try {
    const [[{ enabled }]] = await db.query('SELECT @@SESSION.foreign_key_checks AS enabled');
    if (Number(enabled) !== 1) throw new Error('Aktifkan FOREIGN_KEY_CHECKS pada koneksi migrasi sebelum memperbaiki relasi peminjaman.');

    await checkForOrphans(db);
    const keys = await readForeignKeys(db);
    const repairs = relationships.map(relationship => planRepair(relationship, keys));
    for (const repair of repairs) {
      try {
        await repairForeignKey(db, repair);
      } catch (error) {
        throw new Error(`Gagal memperbaiki foreign key ${relationshipLabel(repair.relationship)}. ${error.message}`, { cause: error });
      }
    }
  } finally {
    await db.query(`DO RELEASE_LOCK(${lockName})`);
  }
}
