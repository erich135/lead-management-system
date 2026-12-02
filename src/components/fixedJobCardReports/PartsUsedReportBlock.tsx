import type { FixedJobCardFieldResolver } from '../../utils/fixedJobCardFieldResolver';

interface Section { id: string; title?: string; visible?: boolean; fields?: Array<{ id: string; type: string; visible?: boolean }> }
interface Props { sections: Section[]; resolver: FixedJobCardFieldResolver }
interface Part { rowId: string; quantity: string; description: string; partNumber: string | null; partNumberUnavailable: boolean }
/** Render only explicitly defined Parts Used answers. Legacy reports return no new markup. */
export function PartsUsedReportBlock({ sections, resolver }: Props) {
  return <>{sections.filter(s => s.visible !== false).flatMap(section => (section.fields || [])
    .filter(field => field.type === 'parts_used' && field.visible !== false)
    .map(field => {
      const raw = resolver.valueMap.get(field.id);
      const value = raw && typeof raw === 'object' ? raw as { noPartsUsed?: unknown; parts?: unknown } : undefined;
      const rows = Array.isArray(value?.parts) ? value.parts as Part[] : undefined;
      const valid = value && typeof value.noPartsUsed === 'boolean' && rows && rows.length <= 100 &&
        (value.noPartsUsed ? rows.length === 0 : rows.length > 0 && rows.every(p => p && typeof p.rowId === 'string' &&
          typeof p.quantity === 'string' && typeof p.description === 'string' && typeof p.partNumberUnavailable === 'boolean' &&
          (p.partNumberUnavailable ? p.partNumber === null : typeof p.partNumber === 'string')));
      return <div key={field.id} className="jcr-block parts-report" data-parts-used={field.id}>
        <div className="jcr-section-title">Parts Used</div>
        <table style={{ width: '100%', tableLayout: 'fixed' }}>
        {valid && !value?.noPartsUsed && <thead><tr><th style={{ width: '10%' }}>Quantity</th><th>Description</th>
          <th style={{ width: '24%' }}>Part Number</th><th style={{ width: '19%' }}>Part number not available</th></tr></thead>}
        <tbody>{!valid ? <tr><td colSpan={4}>Parts Used data is incomplete or unsupported.</td></tr>
          : value?.noPartsUsed ? <tr><td colSpan={4}>No parts used</td></tr>
          : rows!.map(row => <tr key={row.rowId} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
            <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.quantity}</td>
            <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.description}</td>
            <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.partNumberUnavailable ? 'Not available' : row.partNumber}</td>
            <td>{row.partNumberUnavailable ? '✓ Yes' : 'No'}</td>
          </tr>)}</tbody>
      </table></div>;
    }))}</>;
}
