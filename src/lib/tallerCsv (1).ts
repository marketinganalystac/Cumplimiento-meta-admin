import * as XLSX from 'xlsx';

// Reduce el reporte crudo de Taller a las columnas que usa el módulo.
// Mismas reglas que procesarVentasDetalleTaller() en iframeData.ts:
// si cambian allá, hay que cambiarlas aquí.
const SUC: Record<string, string> = {
  'DORADO': 'El Dorado', 'BRISAS DEL GOLF': 'Brisas del Golf', 'TOCUMEN': 'Vía Tocumen', 'CORONADO': 'Coronado',
  'SANTA ELENA': 'Santa Elena', 'CHORRERA': 'Chorrera', 'CHIRIQUI': 'David', 'VISTA HERMOSA': 'Vista Hermosa',
  'VIA PORRAS': 'Vía Porras', 'VILLA LUCRE': 'Villa Lucre', 'CHITRE': 'Chitré', 'SANTIAGO': 'Santiago', 'COSTA VERDE': 'Costa Verde',
};
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const str = (v: unknown) => String(v ?? '').trim();
const norm = (v: unknown) => str(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const num = (v: unknown) => parseFloat(str(v).replace(/[^0-9.-]/g, '')) || 0;
const cell = (v: unknown) => /[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);

// Devuelve [día, mes, año] desde yyyy-mm-dd o dd/mm/yyyy
function fecha(v: unknown): [number, number, number] | null {
  const s = str(v).split(' ')[0];
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return [+m[3], +m[2], +m[1]];
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/);
  if (m) return [+m[1], +m[2], m[3].length === 2 ? 2000 + +m[3] : +m[3]];
  return null;
}

const esEncabezado = (r: unknown[]) => {
  const n = r.map(norm);
  return n.includes('factura') && n.some(x => x.includes('fecha'));
};

// Serial de Excel a dd/mm/yyyy. Las 19:00 exactas son una fecha desplazada por zona horaria (igual que en iframeData.ts)
function serialATexto(v: number): string {
  const off = Math.abs(v - Math.floor(v) - 19 / 24) < 0.0007 ? 1 : 0;
  const d = new Date(Date.UTC(1899, 11, 30 + Math.floor(v) + off));
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

// Excel (.xls/.xlsx) a CSV ya procesado, que es lo que se guarda en la base
export function excelTallerACsv(buffer: ArrayBuffer, name: string): { text: string; name: string } {
  const wb = XLSX.read(buffer, { type: 'array' });
  for (const n of wb.SheetNames) {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: '' });
    const hi = aoa.slice(0, 40).findIndex(esEncabezado);
    if (hi < 0) continue;
    const cFec = aoa[hi].map(norm).findIndex(x => x.includes('fecha'));
    aoa.slice(hi + 1).forEach(r => {
      const v = r[cFec];
      if (typeof v === 'number') r[cFec] = serialATexto(v);
    });
    const crudo = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(aoa));
    const res = recortarTaller(crudo, name);
    if (res.text === crudo) break;
    return res;
  }
  throw new Error('El Excel no tiene datos con las columnas Factura, Fecha, Sucursal, Venta y Placa.');
}

export function recortarTaller(text: string, name: string): { text: string; name: string } {
  const original = { text, name };
  const wb = XLSX.read(text, { type: 'string', raw: true });
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });

  // Si no es el reporte crudo (o ya viene procesado), se deja igual
  const hi = aoa.slice(0, 40).findIndex(r => {
    const n = r.map(norm);
    return n.includes('factura') && n.some(x => x.includes('fecha')) && !n.includes('condicion');
  });
  if (hi < 0) return original;

  const head = aoa[hi].map(norm);
  const col = (fn: (x: string) => boolean) => head.findIndex(fn);
  const cFac = col(x => x === 'factura');
  const cFec = col(x => x.includes('fecha'));
  const cSuc = col(x => x.includes('sucursal'));
  const cVen = col(x => x === 'venta' || x === 'ventas');
  const cPla = col(x => x.includes('placa'));
  const cDes = col(x => x === 'descuento');
  const cUds = col(x => x === 'unidades');
  if (cSuc < 0 || cVen < 0 || cPla < 0) return original;

  const out = ['Mes,Condicion,Contador,Sucursal,Fecha,Venta,Descuento,Unidades'];
  const vistos = new Set<string>();
  for (const r of aoa.slice(hi + 1)) {
    const factura = str(r[cFac]);
    if (!factura || /estad[ií]stica|total/i.test(factura)) continue;
    const d = fecha(r[cFec]);
    const mes = d ? `${MESES[d[1] - 1]}-${String(d[2] % 100).padStart(2, '0')}` : '';
    const fechaTxt = d ? `${String(d[0]).padStart(2, '0')}/${String(d[1]).padStart(2, '0')}/${d[2]}` : '';
    const venta = num(r[cVen]);
    const cond = Math.abs(venta - 13.25) < 0.005 || Math.abs(venta - 25.28) < 0.005 ? 'Revisado' : 'Talleres';
    const suc = SUC[str(r[cSuc]).toUpperCase()] || str(r[cSuc]);
    const key = [String(r[cPla] ?? ''), suc, cond, mes].join('|');
    const cont = vistos.has(key) ? 0 : 1;
    vistos.add(key);
    out.push([mes, cond, cont, suc, fechaTxt, venta, num(r[cDes]), num(r[cUds])].map(cell).join(','));
  }
  if (out.length < 2) return original;
  return { text: out.join('\r\n'), name: name.replace(/(\.(csv|xlsx?))+$/i, '') + '.csv' };
}
