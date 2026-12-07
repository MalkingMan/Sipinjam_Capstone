import { useRef } from 'react';
import { CalendarDays, ChevronDown, ClipboardList, Database, FileText, History, Home, LogOut, Package, ShoppingBag, UserRound, Users } from 'lucide-react';
import type { User } from '../types';
import SchoolIdentity from './SchoolIdentity';

interface NavbarProps {
  currentUser: User;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
  daftarPinjamCount?: number;
  onOpenDaftarPinjam?: () => void;
}

const borrowerNav = [
  { key: 'dashboard', label: 'Beranda', icon: Home },
  { key: 'katalog', label: 'Katalog', icon: Package },
  { key: 'peminjaman_saya', label: 'Peminjaman Saya', icon: ClipboardList },
];

const adminNav = [
  { key: 'dashboard', label: 'Dashboard TU', icon: Home },
  { key: 'admin_inventaris', label: 'Inventaris', icon: Database },
  { key: 'admin_riwayat', label: 'Riwayat Pinjam', icon: History },
  { key: 'admin_accounts', label: 'Kelola Akun', icon: Users },
  { key: 'admin_pengaturan', label: 'Pengaturan Surat', icon: FileText },
  { key: 'admin_kalender_layanan', label: 'Kalender Layanan', icon: CalendarDays },
];

export default function Navbar({ currentUser, activeTab, setActiveTab, onLogout, daftarPinjamCount = 0, onOpenDaftarPinjam }: NavbarProps) {
  const isAdmin = currentUser.role === 'admin';
  const navItems = isAdmin ? adminNav : borrowerNav;
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const mobileMenuToggle = useRef<HTMLElement>(null);
  const activeKey = activeTab === 'form_peminjaman' || activeTab.startsWith('barang_') ? 'katalog' : activeTab;

  function navigate(key: string) {
    if (mobileMenu.current?.open) {
      mobileMenu.current.open = false;
      mobileMenuToggle.current?.focus();
    }
    setActiveTab(key);
  }

  const renderLinks = (className: string) => navItems.map(({ key, label, icon: Icon }) => (
    <button key={key} type="button" aria-current={key === activeKey ? 'page' : undefined} onClick={() => navigate(key)} className={className}>
      <Icon aria-hidden="true" size={18} />
      {label}
    </button>
  ));

  return (
    <header className={`sip-masthead ${isAdmin ? 'sip-masthead-tu' : ''}`}>
      <div className="sip-masthead-inner">
        <button type="button" className="sip-brand-link" onClick={() => navigate('dashboard')}>
          <SchoolIdentity />
        </button>
        <nav className="sip-desktop-nav" aria-label={isAdmin ? 'Navigasi Tata Usaha' : 'Navigasi peminjam'}>
          {renderLinks('sip-nav-item')}
        </nav>
        {isAdmin ? (
          <details className="sip-tu-menu" ref={mobileMenu} onKeyDown={(event) => {
            if (event.key === 'Escape' && mobileMenu.current?.open) {
              mobileMenu.current.open = false;
              mobileMenuToggle.current?.focus();
            }
          }}>
            <summary ref={mobileMenuToggle}>
              Menu TU <ChevronDown aria-hidden="true" size={16} />
            </summary>
            <nav aria-label="Menu Tata Usaha">
              {renderLinks('sip-menu-item')}
              <button type="button" className="sip-menu-item" onClick={() => navigate('profil_saya')}><UserRound aria-hidden="true" size={18} /> Profil petugas</button>
              <button type="button" className="sip-menu-item" onClick={onLogout}><LogOut aria-hidden="true" size={18} /> Keluar dari akun</button>
            </nav>
          </details>
        ) : (
          <nav className="sip-bottom-nav" aria-label="Navigasi peminjam di ponsel">
            {renderLinks('sip-nav-item')}
          </nav>
        )}
        <div className="sip-account-actions">
          {!isAdmin && (
            <button type="button" className="sip-nav-item sip-nav-cart" onClick={onOpenDaftarPinjam} aria-label={`Buka daftar pinjam, ${daftarPinjamCount} unit`}>
              <ShoppingBag aria-hidden="true" size={18} />
              <span className="hidden lg:inline">Daftar Pinjam ·</span> {daftarPinjamCount}
            </button>
          )}
          <button type="button" className="sip-nav-item" title="Edit profil" aria-label="Edit profil" aria-current={activeKey === 'profil_saya' ? 'page' : undefined} onClick={() => navigate('profil_saya')}>
            <UserRound aria-hidden="true" size={18} />
            <span className="hidden max-w-28 truncate lg:inline">{isAdmin ? 'Petugas TU' : currentUser.nama}</span>
          </button>
          <button type="button" className="sip-nav-item" aria-label="Keluar dari akun" title="Keluar dari akun" onClick={onLogout}>
            <LogOut aria-hidden="true" size={18} />
          </button>
        </div>
      </div>
    </header>
  );
}
