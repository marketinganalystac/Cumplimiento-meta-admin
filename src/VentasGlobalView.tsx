import { useRef, useEffect, useState, useCallback } from 'react';
import { GLOBAL_B64 } from './iframeData';

// El HTML está en UTF-8: se decodifica así para no dañar tildes ni símbolos
const html = new TextDecoder().decode(Uint8Array.from(atob(GLOBAL_B64), c => c.charCodeAt(0)));

interface Props {
  onGoConsole: () => void;
  active: boolean;
  csvText?: string | null;
  csvName?: string | null;
  isAdmin: boolean;
}

export default function VentasGlobalView({ onGoConsole, active, csvText, csvName, isAdmin }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [opened, setOpened] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => { if (active) setOpened(true); }, [active]);

  const send = useCallback((msg: object) => frameRef.current?.contentWindow?.postMessage(msg, '*'), []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === frameRef.current?.contentWindow && e.data?.type === 'goConsole') onGoConsole();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onGoConsole]);

  useEffect(() => { if (ready) send({ type: 'setRole', isAdmin }); }, [ready, isAdmin, send]);
  useEffect(() => { if (ready && csvText) send({ type: 'csvData', text: csvText, name: csvName }); }, [ready, csvText, csvName, send]);

  return (
    <div className="suc-frame-wrap">
      {opened && <iframe ref={frameRef} srcDoc={html} onLoad={() => setReady(true)} title="Reporte de ventas global" />}
    </div>
  );
}
