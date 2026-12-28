import { useState, useEffect } from 'react';
import LoginView from './LoginView';
import ConsoleView from './ConsoleView';
import TallerView from './TallerView';
import PendingView from './PendingView';
import SucursalView from './SucursalView';
import VendedorView from './VendedorView';
import CreditosView from './CreditosView';
import VentasGlobalView from './VentasGlobalView';
import { saveCSV, loadCSV, getSession, signOut, isAdmin, supabase } from './lib/supabase';
import type { User } from '@supabase/supabase-js';

type ViewName = 'console' | 'taller' | 'pending' | 'sucursal' | 'vendedor' | 'creditos' | 'global';

// ── Navegación por hash (#/taller, #/creditos, ...) ───────────
// El hash nunca se envía al servidor, solo decide qué vista mostrar.
// La seguridad sigue dependiendo de la sesión de Supabase.
const VALID_VIEWS: ViewName[] = ['console', 'taller', 'pending', 'sucursal', 'vendedor', 'creditos', 'global'];

function loadPendingInfo(): { nombre: string; num: number } {
  try {
    return JSON.parse(sessionStorage.getItem('pendingInfo') || '') as { nombre: string; num: number };
  } catch {
    return { nombre: '', num: 0 };
  }
}

async function gzipToB64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + 0x8000)));
  }
  return 'gz:' + btoa(bin);
}

async function maybeGunzip(text: string): Promise<string> {
  if (!text.startsWith('gz:')) return text; // filas viejas sin comprimir
  const bytes = Uint8Array.from(atob(text.slice(3)), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

function viewFromHash(): ViewName {
  const h = window.location.hash.replace(/^#\/?/, '');
  if (!(VALID_VIEWS as string[]).includes(h)) return 'console';
  // "pending" necesita datos; si no los hay, volver al portal
  if (h === 'pending' && !loadPendingInfo().nombre) return 'console';
  return h as ViewName;
}

function navigate(v: ViewName) {
  window.location.hash = v === 'console' ? '' : '/' + v;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [view, setView] = useState<ViewName>(viewFromHash);
  const [pendingInfo, setPendingInfo] = useState(loadPendingInfo);

  // CSV general
  const [portalCSVText, setPortalCSVText] = useState<string | null>(null);
  const [portalCSVName, setPortalCSVName] = useState<string | null>(null);
  const [portalCSVUpdatedAt, setPortalCSVUpdatedAt] = useState<string | null>(null);
  const [csvLoading, setCsvLoading] = useState(true);

  // CSV Taller
  const [tallerCSVText, setTallerCSVText] = useState<string | null>(null);
  const [tallerCSVName, setTallerCSVName] = useState<string | null>(null);
  const [tallerCSVUpdatedAt, setTallerCSVUpdatedAt] = useState<string | null>(null);
  const [tallerCsvLoading, setTallerCsvLoading] = useState(true);

  // CSV Maestro Clientes (Créditos)
  const [maestroCSVText, setMaestroCSVText] = useState<string | null>(null);
  const [maestroCSVName, setMaestroCSVName] = useState<string | null>(null);
  const [maestroCSVUpdatedAt, setMaestroCSVUpdatedAt] = useState<string | null>(null);
  const [maestroCsvLoading, setMaestroCsvLoading] = useState(true);

  // ── Verificar sesión al iniciar ──────────────────────────────
  useEffect(() => {
    getSession().then(session => {
      setUser(session?.user ?? null);
      setAuthLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  // ── Escuchar cambios del hash (atrás/adelante, enlaces directos) ──
  useEffect(() => {
    const onHashChange = () => {
      setView(viewFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // ── Cargar CSVs desde Supabase cuando hay sesión ─────────────
  useEffect(() => {
    if (!user) return;
    Promise.all([
      loadCSV('portal_csv').then(saved => {
        if (saved?.text) { setPortalCSVText(saved.text); setPortalCSVName(saved.name); setPortalCSVUpdatedAt(saved.updatedAt); }
      }),
      loadCSV('taller_csv').then(async saved => {
        if (saved?.text) {
          setTallerCSVText(await maybeGunzip(saved.text));
          setTallerCSVName(saved.name);
          setTallerCSVUpdatedAt(saved.updatedAt);
        }
      }),
      loadCSV('maestro_csv').then(saved => {
        if (saved?.text) { setMaestroCSVText(saved.text); setMaestroCSVName(saved.name); setMaestroCSVUpdatedAt(saved.updatedAt); }
      }),
    ]).finally(() => {
      setCsvLoading(false);
      setTallerCsvLoading(false);
      setMaestroCsvLoading(false);
    });
  }, [user]);

  function goConsole() { navigate('console'); }
  function openTaller() { navigate('taller'); }
  function openSucursal() { navigate('sucursal'); }
  function openVendedor() { navigate('vendedor'); }
  function openCreditos() { navigate('creditos'); }
  function openGlobal() { navigate('global'); }
  function openPending(nombre: string, num: number) {
    const info = { nombre, num };
    sessionStorage.setItem('pendingInfo', JSON.stringify(info));
    setPendingInfo(info);
    navigate('pending');
  }

  async function handleCSVLoad(text: string, name: string) {
    setPortalCSVText(text); setPortalCSVName(name);
    const updatedAt = await saveCSV('portal_csv', text, name);
    setPortalCSVUpdatedAt(updatedAt);
  }

  async function handleTallerCSVLoad(text: string, name: string) {
    setTallerCSVText(text); setTallerCSVName(name);
    const updatedAt = await saveCSV('taller_csv', await gzipToB64(text), name);
    setTallerCSVUpdatedAt(updatedAt);
  }

  async function handleMaestroCSVLoad(text: string, name: string) {
    setMaestroCSVText(text); setMaestroCSVName(name);
    const updatedAt = await saveCSV('maestro_csv', text, name);
    setMaestroCSVUpdatedAt(updatedAt);
  }

  async function handleLogout() {
    await signOut();
    setUser(null);
    sessionStorage.removeItem('pendingInfo');
    navigate('console');
  }

  // ── Estados de carga y auth ──────────────────────────────────
  if (authLoading) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', background: '#0d1117', color: '#8fa8cc', fontSize: '14px', gap: '10px'
      }}>
        <div style={{
          width: '18px', height: '18px', border: '2px solid #F5C518',
          borderTopColor: 'transparent', borderRadius: '50%',
          animation: 'spin 0.8s linear infinite'
        }} />
        Verificando sesión...
      </div>
    );
  }

  if (!user) return <LoginView onLogin={() => {}} />;

  // ── Esperar a que carguen las bases antes de montar las vistas ──
  if (csvLoading || tallerCsvLoading || maestroCsvLoading) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', background: '#0d1117', color: '#8fa8cc', fontSize: '14px', gap: '10px'
      }}>
        <div style={{
          width: '18px', height: '18px', border: '2px solid #F5C518',
          borderTopColor: 'transparent', borderRadius: '50%',
          animation: 'spin 0.8s linear infinite'
        }} />
        Cargando bases de datos...
      </div>
    );
  }

  const admin = isAdmin(user);

  return (
    <div>
      <div style={{ display: view === 'console' ? 'block' : 'none' }}>
        <ConsoleView
          onOpenTaller={openTaller}
          onOpenSucursal={openSucursal}
          onOpenVendedor={openVendedor}
          onOpenCreditos={openCreditos}
          onOpenGlobal={openGlobal}
          onOpenPending={openPending}
          portalCSVText={portalCSVText}
          portalCSVName={portalCSVName}
          portalCSVUpdatedAt={portalCSVUpdatedAt}
          onCSVLoad={handleCSVLoad}
          csvLoading={csvLoading}
          tallerCSVName={tallerCSVName}
          tallerCSVUpdatedAt={tallerCSVUpdatedAt}
          onTallerCSVLoad={handleTallerCSVLoad}
          tallerCsvLoading={tallerCsvLoading}
          maestroCSVName={maestroCSVName}
          maestroCSVUpdatedAt={maestroCSVUpdatedAt}
          onMaestroCSVLoad={handleMaestroCSVLoad}
          maestroCsvLoading={maestroCsvLoading}
          isAdmin={admin}
          userEmail={user.email ?? ''}
          onLogout={handleLogout}
        />
      </div>
      <div style={{ display: view === 'taller' ? 'block' : 'none' }}>
        <TallerView
          onGoConsole={goConsole}
          active={view === 'taller'}
          csvText={tallerCSVText}
          csvName={tallerCSVName}
          isAdmin={admin}
        />
      </div>
      <div style={{ display: view === 'pending' ? 'block' : 'none' }}>
        <PendingView onGoConsole={goConsole} nombre={pendingInfo.nombre} />
      </div>
      <div style={{ display: view === 'sucursal' ? 'block' : 'none' }}>
        <SucursalView
          onGoConsole={goConsole}
          csvText={portalCSVText}
          csvName={portalCSVName}
          active={view === 'sucursal'}
          isAdmin={admin}
        />
      </div>
      <div style={{ display: view === 'vendedor' ? 'block' : 'none' }}>
        <VendedorView
          onGoConsole={goConsole}
          csvText={portalCSVText}
          csvName={portalCSVName}
          active={view === 'vendedor'}
          isAdmin={admin}
        />
      </div>
      <div style={{ display: view === 'global' ? 'block' : 'none' }}>
        <VentasGlobalView
          onGoConsole={goConsole}
          csvText={portalCSVText}
          csvName={portalCSVName}
          active={view === 'global'}
          isAdmin={admin}
        />
      </div>
      <div style={{ display: view === 'creditos' ? 'block' : 'none' }}>
        <CreditosView
          onGoConsole={goConsole}
          csvText={portalCSVText}
          csvName={portalCSVName}
          maestroCsvText={maestroCSVText}
          maestroCsvName={maestroCSVName}
          active={view === 'creditos'}
          isAdmin={admin}
        />
      </div>
    </div>
  );
}
