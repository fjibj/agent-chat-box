import { useEffect, useState } from 'react';

interface PrivacyAuditRecord {
  id: string;
  ts: number;
  group_id: string | null;
  domain_id: string | null;
  task_id: string | null;
  channel: string;
  level: string;
  decision: string;
  reason: string | null;
  entity_counts: Record<string, number> | null;
  payload_hash: string | null;
  policy_id: string | null;
  attestation_id: string | null;
}

const DECISION_OPTIONS = ['all', 'allow', 'redact', 'deny', 'require_approval'];

function auditUrl(decision: string): string {
  return decision === 'all' ? '/api/privacy/audit' : `/api/privacy/audit?decision=${decision}`;
}

function formatEntityCounts(counts: Record<string, number> | null | undefined): string {
  const entries = Object.entries(counts ?? {});
  if (entries.length === 0) return 'none';
  return entries.map(([type, count]) => `${type}:${count}`).join(' ');
}

function formatHash(hash: string | null | undefined): string {
  return hash ? hash.slice(0, 8) : '-';
}

export function PrivacyAuditPage() {
  const [decision, setDecision] = useState('all');
  const [records, setRecords] = useState<PrivacyAuditRecord[]>([]);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(false);

    fetch(auditUrl(decision))
      .then(res => {
        if (!res.ok) throw new Error('Failed to load privacy audit');
        return res.json();
      })
      .then((data: { records?: PrivacyAuditRecord[] }) => {
        if (cancelled) return;
        setRecords(data?.records ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setRecords([]);
        setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [decision, reloadKey]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Header with filter and refresh */}
      <div className="p-4 border-b border-gray-700 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Privacy Audit</h2>
        <div className="flex items-center gap-2">
          <select
            data-testid="audit-decision-filter"
            value={decision}
            onChange={e => setDecision(e.target.value)}
            className="bg-gray-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {DECISION_OPTIONS.map(option => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button
            data-testid="audit-refresh"
            onClick={() => setReloadKey(key => key + 1)}
            className="px-3 py-1.5 bg-blue-600 rounded-lg text-sm hover:bg-blue-700"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Audit records */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 max-w-3xl">
        {error ? (
          <div
            data-testid="audit-error"
            className="p-3 bg-red-900/50 border border-red-700 rounded-lg text-red-200 text-sm"
          >
            Failed to load privacy audit
          </div>
        ) : records.length === 0 ? (
          <div data-testid="audit-empty" className="text-sm text-gray-500">
            No privacy audit records
          </div>
        ) : (
          records.map(record => (
            <div
              key={record.id}
              data-testid="audit-row"
              data-decision={record.decision}
              data-level={record.level}
              className="bg-gray-800 border border-gray-700 rounded-lg p-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span data-testid="audit-level" className="text-xs px-2 py-0.5 rounded bg-gray-700 text-white">
                  {record.level}
                </span>
                <span data-testid="audit-decision" className="text-xs px-2 py-0.5 rounded bg-blue-900/50 text-blue-200">
                  {record.decision}
                </span>
                <span data-testid="audit-channel" className="text-xs text-gray-400">
                  {record.channel}
                </span>
                <span data-testid="audit-hash" className="text-xs font-mono text-gray-500">
                  {formatHash(record.payload_hash)}
                </span>
              </div>
              <div className="mt-2 text-gray-300">
                Reason: <span data-testid="audit-reason">{record.reason ?? '-'}</span>
              </div>
              <div className="mt-1 text-xs text-gray-400">
                Entities: <span data-testid="audit-entities">{formatEntityCounts(record.entity_counts)}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
