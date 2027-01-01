import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AgentLogEntry,
  AgentProposalKind,
  AgentProposalOutcome,
} from '../types/models';

const VALID_KINDS = new Set<AgentProposalKind>([
  'none',
  'sales_invoice',
  'approve_staff_entry',
  'adjust_stock',
]);

const VALID_OUTCOMES = new Set<AgentProposalOutcome>([
  'none',
  'proposed',
  'executed',
  'rejected',
  'error',
]);

function mapAgentLogDoc(id: string, d: DocumentData): AgentLogEntry {
  const createdAtRaw = d.createdAt;
  const createdAtIso =
    typeof d.createdAtIso === 'string' && d.createdAtIso.trim()
      ? d.createdAtIso.trim()
      : createdAtRaw && typeof (createdAtRaw as { toDate?: () => Date }).toDate === 'function'
        ? (createdAtRaw as { toDate: () => Date }).toDate().toISOString()
        : new Date().toISOString();

  return {
    id,
    uid: String(d.uid ?? ''),
    adminName: String(d.adminName ?? 'Admin'),
    workspaceId: String(d.workspaceId ?? ''),
    prompt: String(d.prompt ?? ''),
    stepCount: Math.max(0, Math.min(10, Math.round(Number(d.stepCount) || 0))),
    toolNames: Array.isArray(d.toolNames)
      ? d.toolNames.slice(0, 20).map((t) => String(t))
      : [],
    stepsJson: String(d.stepsJson ?? '[]'),
    proposalKind:
      typeof d.proposalKind === 'string' && VALID_KINDS.has(d.proposalKind as AgentProposalKind)
        ? (d.proposalKind as AgentProposalKind)
        : 'none',
    proposalOutcome:
      typeof d.proposalOutcome === 'string' &&
      VALID_OUTCOMES.has(d.proposalOutcome as AgentProposalOutcome)
        ? (d.proposalOutcome as AgentProposalOutcome)
        : 'none',
    replyPreview: String(d.replyPreview ?? ''),
    createdAtIso,
  };
}

/**
 * Creates an immutable Admin-only audit log entry inside top-level `agent_logs/{logId}`.
 */
export async function createAgentLogDoc(entry: AgentLogEntry): Promise<void> {
  const path = `agent_logs/${entry.id}`;
  const payload = {
    uid: entry.uid.slice(0, 128),
    adminName: (entry.adminName || 'Admin').slice(0, 120),
    workspaceId: entry.workspaceId.slice(0, 128),
    prompt: (entry.prompt || '(action)').slice(0, 1000),
    stepCount: Math.max(0, Math.min(10, Math.round(entry.stepCount || 0))),
    toolNames: entry.toolNames.slice(0, 20).map((t) => String(t).slice(0, 64)),
    stepsJson: entry.stepsJson.slice(0, 12_000),
    proposalKind: VALID_KINDS.has(entry.proposalKind) ? entry.proposalKind : 'none',
    proposalOutcome: VALID_OUTCOMES.has(entry.proposalOutcome) ? entry.proposalOutcome : 'none',
    replyPreview: entry.replyPreview.slice(0, 1000),
    createdAtIso: (entry.createdAtIso || new Date().toISOString()).slice(0, 40),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'agent_logs', entry.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/**
 * Lists recent immutable Agent audit logs for the Admin's workspace.
 * Sorts client-side by `createdAtIso` desc to avoid composite index requirements on Spark plan.
 */
export async function listRecentAgentLogs(
  workspaceId: string,
  maxResults = 25,
): Promise<AgentLogEntry[]> {
  const path = 'agent_logs';
  try {
    const q = query(
      collection(db, 'agent_logs'),
      where('workspaceId', '==', workspaceId),
      limit(40),
    );
    const snap = await getDocs(q);
    const items: AgentLogEntry[] = [];
    snap.forEach((docSnap) => {
      items.push(mapAgentLogDoc(docSnap.id, docSnap.data()));
    });
    items.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    return items.slice(0, maxResults);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
