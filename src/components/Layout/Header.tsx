import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShoppingCart, LogOut, Settings, Map, Info, Ticket, TreePine, Flower, Library, ChevronDown, Leaf, Grid3x3, BookOpen } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSelections } from '../../contexts/SelectionsContext';
import { useOpenTicketCount } from '../../hooks/useOpenTicketCount';
import { NotificationBell } from '../Notifications/NotificationBell';

export const Header: React.FC = () => {
  const { user, isAdmin, signOut } = useAuth();
  const { selections } = useSelections();
  const location = useLocation();
  const [plantsMenuOpen, setPlantsMenuOpen] = useState(false);
  const [mobilePlantsOpen, setMobilePlantsOpen] = useState(false);
  const plantsMenuRef = useRef<HTMLDivElement>(null);
  const mobilePlantsMenuRef = useRef<HTMLDivElement>(null);

  const selectionCount = selections.length;
  const openCount = useOpenTicketCount(isAdmin);

  const openBadge = isAdmin && openCount > 0 ? (
    <span
      className="ml-1.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold leading-5 text-white"
      title={`${openCount} offene${openCount === 1 ? 's' : ''} Ticket${openCount === 1 ? '' : 's'}`}
    >
      {openCount}
    </span>
  ) : null;

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      const insideDesktopMenu = plantsMenuRef.current?.contains(target);
      const insideMobileMenu = mobilePlantsMenuRef.current?.contains(target);
      if (!insideDesktopMenu && !insideMobileMenu) {
        setPlantsMenuOpen(false);
        setMobilePlantsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const isPlantsActive =
    location.pathname === '/plants' ||
    location.pathname.startsWith('/plant/') ||
    location.pathname === '/bluehkalender' ||
    location.pathname.startsWith('/bluehkalender') ||
    location.pathname.startsWith('/booklet-cover') ||
    location.pathname === '/tree-benefits' ||
    location.pathname === '/planting-plan';

  const navLinkClass = (isActive: boolean) =>
    `text-sm font-medium transition-colors flex items-center ${
      isActive ? 'text-cyan-600' : 'text-gray-600 hover:text-cyan-600'
    }`;

  const mobileLinkClass = (isActive: boolean) =>
    `text-gray-600 hover:text-cyan-600 font-medium transition-colors ${
      isActive ? 'text-cyan-600' : ''
    }`;

  return (
    <header className="relative z-[1100] bg-white border-b border-gray-200 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link to="/" className="flex items-center space-x-3">
            <img src="/enea-logo.png" alt="Enea Logo" className="h-8" />
            <div className="flex flex-col">
              <span className="text-xl font-bold text-gray-700 leading-none">
                Enea Academy
              </span>
            </div>
          </Link>

          {/* Desktop nav */}
          <nav className="hidden md:flex items-center space-x-7">
            <Link
              to="/zone-map"
              className={navLinkClass(location.pathname === '/zone-map')}
            >
              <Map className="w-4 h-4 mr-1.5" />
              Zone Map
            </Link>

            {/* Plants group with dropdown */}
            <div ref={plantsMenuRef} className="relative">
              <button
                className={navLinkClass(isPlantsActive)}
                onClick={() => setPlantsMenuOpen(!plantsMenuOpen)}
              >
                <Leaf className="w-4 h-4 mr-1.5" />
                Plants
                <ChevronDown className={`w-3.5 h-3.5 ml-1 transition-transform ${plantsMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {plantsMenuOpen && (
                <div className="absolute left-1/2 top-full z-50 w-56 -translate-x-1/2 pt-3">
                  <div className="overflow-hidden rounded-xl border border-gray-200 bg-white py-2 shadow-xl ring-1 ring-black/5">
                    <Link
                      to="/plants"
                      className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-cyan-50 hover:text-cyan-600 transition-colors"
                      onClick={() => setPlantsMenuOpen(false)}
                    >
                      <Leaf className="w-4 h-4 mr-3 text-gray-400" />
                      Plant Catalog
                    </Link>
                    {user && (
                      <Link
                        to="/bluehkalender"
                        className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-cyan-50 hover:text-cyan-600 transition-colors"
                        onClick={() => setPlantsMenuOpen(false)}
                      >
                        <Flower className="w-4 h-4 mr-3 text-gray-400" />
                        Bloom Calendar
                      </Link>
                    )}
                    {user && (
                      <Link
                        to="/booklet-cover"
                        className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-cyan-50 hover:text-cyan-600 transition-colors"
                        onClick={() => setPlantsMenuOpen(false)}
                      >
                        <BookOpen className="w-4 h-4 mr-3 text-gray-400" />
                        Booklet Cover
                      </Link>
                    )}
                    {isAdmin && (
                      <Link
                        to="/tree-benefits"
                        className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-cyan-50 hover:text-cyan-600 transition-colors"
                        onClick={() => setPlantsMenuOpen(false)}
                      >
                        <TreePine className="w-4 h-4 mr-3 text-gray-400" />
                        Tree Benefits
                      </Link>
                    )}
                    {isAdmin && (
                      <Link
                        to="/planting-plan"
                        className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-cyan-50 hover:text-cyan-600 transition-colors"
                        onClick={() => setPlantsMenuOpen(false)}
                      >
                        <Grid3x3 className="w-4 h-4 mr-3 text-gray-400" />
                        Planting Plan
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>

            <Link
              to="/stones"
              className={navLinkClass(location.pathname === '/stones' || location.pathname.startsWith('/stone/'))}
            >
              Stones
            </Link>

            {user && (
              <Link
                to="/library"
                className={navLinkClass(location.pathname === '/library')}
              >
                <Library className="w-4 h-4 mr-1.5" />
                Library
              </Link>
            )}

            <Link
              to="/additional-information"
              className={navLinkClass(location.pathname === '/additional-information')}
            >
              <Info className="w-4 h-4 mr-1.5" />
              Info
            </Link>

            <Link
              to="/tickets"
              className={navLinkClass(location.pathname === '/tickets')}
            >
              <Ticket className="w-4 h-4 mr-1.5" />
              Support
              {openBadge}
            </Link>

            {isAdmin && (
              <Link
                to="/admin"
                className={navLinkClass(location.pathname === '/admin')}
              >
                <Settings className="w-4 h-4 mr-1.5" />
                Admin
              </Link>
            )}
          </nav>

          <div className="flex items-center space-x-5">
            <Link
              to="/selections"
              className="relative flex items-center text-gray-600 hover:text-orange-500 transition-colors"
            >
              <ShoppingCart className="w-6 h-6" />
              {selectionCount > 0 && (
                <span className="absolute -top-1.5 -right-2 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-orange-500 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
                  {selectionCount}
                </span>
              )}
            </Link>

            {user && <NotificationBell />}

            {user && (
              <button
                onClick={signOut}
                className="flex items-center space-x-2 text-gray-600 hover:text-orange-500 transition-colors"
                title="Sign out"
              >
                <LogOut className="w-5 h-5" />
                <span className="hidden sm:inline text-sm font-medium">Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile nav */}
        <nav className="md:hidden flex items-center space-x-5 pb-3 overflow-x-auto">
          <Link
            to="/zone-map"
            className={mobileLinkClass(location.pathname === '/zone-map')}
          >
            Map
          </Link>

          {/* Plants group - expandable on mobile */}
          <div ref={mobilePlantsMenuRef} className="relative shrink-0">
            <button
              onClick={() => setMobilePlantsOpen(!mobilePlantsOpen)}
              className={mobileLinkClass(isPlantsActive)}
            >
              Plants
              <ChevronDown className={`ml-1 inline h-3.5 w-3.5 transition-transform ${mobilePlantsOpen ? 'rotate-180' : ''}`} />
            </button>
            {mobilePlantsOpen && (
              <div className="absolute left-0 top-full z-50 w-52 pt-3">
                <div className="overflow-hidden rounded-xl border border-gray-200 bg-white py-2 shadow-xl ring-1 ring-black/5">
                  <Link
                    to="/plants"
                    onClick={() => setMobilePlantsOpen(false)}
                    className="flex items-center px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-cyan-50 hover:text-cyan-700"
                  >
                    <Leaf className="mr-3 h-4 w-4 text-gray-400" />
                    Plant Catalog
                  </Link>
                  {user && (
                    <Link
                      to="/bluehkalender"
                      onClick={() => setMobilePlantsOpen(false)}
                      className="flex items-center px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-cyan-50 hover:text-cyan-700"
                    >
                      <Flower className="mr-3 h-4 w-4 text-gray-400" />
                      Bloom Calendar
                    </Link>
                  )}
                  {user && (
                    <Link
                      to="/booklet-cover"
                      onClick={() => setMobilePlantsOpen(false)}
                      className="flex items-center px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-cyan-50 hover:text-cyan-700"
                    >
                      <BookOpen className="mr-3 h-4 w-4 text-gray-400" />
                      Booklet Cover
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      to="/tree-benefits"
                      onClick={() => setMobilePlantsOpen(false)}
                      className="flex items-center px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-cyan-50 hover:text-cyan-700"
                    >
                      <TreePine className="mr-3 h-4 w-4 text-gray-400" />
                      Tree Benefits
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      to="/planting-plan"
                      onClick={() => setMobilePlantsOpen(false)}
                      className="flex items-center px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-cyan-50 hover:text-cyan-700"
                    >
                      <Grid3x3 className="mr-3 h-4 w-4 text-gray-400" />
                      Planting Plan
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>

          <Link
            to="/stones"
            className={mobileLinkClass(location.pathname === '/stones' || location.pathname.startsWith('/stone/'))}
          >
            Stones
          </Link>
          {user && (
            <Link
              to="/library"
              className={mobileLinkClass(location.pathname === '/library')}
            >
              Library
            </Link>
          )}
          <Link
            to="/additional-information"
            className={mobileLinkClass(location.pathname === '/additional-information')}
          >
            Info
          </Link>
          <Link
            to="/tickets"
            className={mobileLinkClass(location.pathname === '/tickets')}
          >
            Support
            {openBadge}
          </Link>
          {isAdmin && (
            <Link
              to="/admin"
              className={mobileLinkClass(location.pathname === '/admin')}
            >
              Admin
            </Link>
          )}
        </nav>
      </div>

    </header>
  );
};
