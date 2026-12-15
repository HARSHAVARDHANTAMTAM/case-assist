import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ATTACHMENT_LIMITS, type CaseEvidenceItem } from '../types/case';

export const ALLOWED_EVIDENCE_ACCEPT =
  '.jpg,.jpeg,.png,.webp,.pdf,.txt,.doc,.docx';

export const EVIDENCE_CATEGORY_OPTIONS = [
  'Incident Screenshot / Photo',
  'Bank Statement / UTR Receipt',
  'FIR / Police Investigation Record',
  'Legal Notice / Court Filing',
  'Call Log / Witness Statement',
  'Supporting Document',
] as const;

export function formatEvidenceBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateEvidenceFile(file: File): string | null {
  const allowed = ATTACHMENT_LIMITS.allowedContentTypes as readonly string[];
  if (!allowed.includes(file.type)) {
    return `Unsupported file type (${file.type || 'unknown'}). Allowed: JPG, PNG, WEBP, PDF, TXT, DOC, DOCX.`;
  }
  if (file.size <= 0 || file.size > ATTACHMENT_LIMITS.maxSizeBytes) {
    return `File "${file.name}" exceeds the 10 MB limit.`;
  }
  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export async function uploadCaseEvidenceFile(
  caseId: string,
  file: File,
  bearerToken: string,
  categoryLabel = 'Supporting Document'
): Promise<CaseEvidenceItem> {
  const err = validateEvidenceFile(file);
  if (err) throw new Error(err);

  const dataUrl = await readFileAsDataUrl(file);
  const res = await fetch(`/api/cases/${caseId}/evidence`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearerToken}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      contentType: file.type,
      base64Data: dataUrl,
      categoryLabel,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.evidenceItem) {
    throw new Error(data.error || `Failed to upload "${file.name}".`);
  }
  return data.evidenceItem as CaseEvidenceItem;
}

interface PortalEvidencePanelProps {
  caseId: string;
  initialItems?: CaseEvidenceItem[];
  canUpload: boolean;
  canDeleteAll?: boolean;
  currentActorUid?: string;
  defaultCategoryLabel?: string;
  heading?: string;
  subtitle?: string;
  getBearerToken: () => Promise<string | null>;
  onEvidenceChanged?: (items: CaseEvidenceItem[]) => void;
}

export const PortalEvidencePanel: React.FC<PortalEvidencePanelProps> = ({
  caseId,
  initialItems,
  canUpload,
  canDeleteAll = false,
  currentActorUid,
  defaultCategoryLabel = 'Supporting Document',
  heading = 'Case Evidence & Uploaded Files',
  subtitle = 'Upload photos, screenshots, bank receipts, FIR copies, or legal notices (shared across Citizen, Police & Lawyer).',
  getBearerToken,
  onEvidenceChanged,
}) => {
  const [items, setItems] = useState<CaseEvidenceItem[]>(initialItems || []);
  const [loadingList, setLoadingList] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [categoryLabel, setCategoryLabel] = useState(defaultCategoryLabel);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    item: CaseEvidenceItem;
    objectUrl: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setItems(initialItems || []);
  }, [initialItems, caseId]);

  useEffect(() => {
    setCategoryLabel(defaultCategoryLabel);
  }, [defaultCategoryLabel]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const token = await getBearerToken();
      if (!token) return;
      setLoadingList(true);
      try {
        const res = await fetch(`/api/cases/${caseId}/evidence`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.evidenceItems)) {
          setItems(data.evidenceItems as CaseEvidenceItem[]);
        }
      } catch {
        // Keep initialItems on transient error
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [caseId, getBearerToken]);

  useEffect(() => {
    return () => {
      if (previewData?.objectUrl) {
        URL.revokeObjectURL(previewData.objectUrl);
      }
    };
  }, [previewData]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !canUpload) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const token = await getBearerToken();
    if (!token) {
      setErrorMsg('Please sign in to upload evidence files.');
      return;
    }

    const files = Array.from(fileList);
    setUploading(true);
    try {
      const uploaded: CaseEvidenceItem[] = [];
      for (const file of files) {
        const created = await uploadCaseEvidenceFile(caseId, file, token, categoryLabel);
        uploaded.push(created);
      }
      const nextList = [...uploaded, ...items];
      setItems(nextList);
      onEvidenceChanged?.(nextList);
      setSuccessMsg(
        uploaded.length === 1
          ? `Uploaded "${uploaded[0].fileName}" to case vault.`
          : `Uploaded ${uploaded.length} evidence files to case vault.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload evidence.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const fetchEvidenceBlobUrl = async (item: CaseEvidenceItem): Promise<string> => {
    const token = await getBearerToken();
    if (!token) throw new Error('Sign in required to view evidence.');
    const res = await fetch(`/api/cases/${caseId}/evidence/${item.id}/file`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || 'Unable to load evidence file.');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  };

  const handlePreview = async (item: CaseEvidenceItem) => {
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      const objectUrl = await fetchEvidenceBlobUrl(item);
      if (previewData?.objectUrl) {
        URL.revokeObjectURL(previewData.objectUrl);
      }
      setPreviewData({ item, objectUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to preview evidence.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (item: CaseEvidenceItem) => {
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      const objectUrl = await fetchEvidenceBlobUrl(item);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = item.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to download evidence.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: CaseEvidenceItem) => {
    setBusyId(item.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = await getBearerToken();
      if (!token) throw new Error('Sign in required to delete evidence.');
      const res = await fetch(`/api/cases/${caseId}/evidence/${item.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to remove evidence file.');
      }
      const nextList = items.filter((i) => i.id !== item.id);
      setItems(nextList);
      onEvidenceChanged?.(nextList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const renderIcon = (contentType: string) => {
    if (contentType.startsWith('image/')) {
      return <ImageIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />;
    }
    if (contentType === 'application/pdf') {
      return <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />;
    }
    return <FileSpreadsheet className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />;
  };

  const getRoleBadge = (role: string) => {
    if (role === 'police') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-[10px]">
          Police
        </span>
      );
    }
    if (role === 'lawyer') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 font-semibold text-[10px]">
          Advocate
        </span>
      );
    }
    return (
      <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-[10px]">
        Citizen
      </span>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>
              {heading} ({items.length})
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>

        {canUpload && (
          <div className="flex flex-wrap items-center gap-2 no-print">
            <select
              value={categoryLabel}
              onChange={(e) => setCategoryLabel(e.target.value)}
              className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              aria-label="Evidence document type"
            >
              {EVIDENCE_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ALLOWED_EVIDENCE_ACCEPT}
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500 rounded-lg shadow-sm disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              {uploading ? 'Uploading...' : 'Upload Evidence'}
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300 font-medium">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="px-3.5 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
          {successMsg}
        </div>
      )}

      {loadingList && items.length === 0 ? (
        <div className="py-4 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading case evidence files...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
          No evidence files uploaded to the shared case vault yet. Supported: JPG, PNG, WEBP, PDF,
          TXT, DOC, DOCX (up to 10 MB each).
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const canRemove =
              canDeleteAll ||
              (Boolean(currentActorUid) && item.uploadedByUid === currentActorUid);
            const isBusy = busyId === item.id;
            const canPreview =
              item.contentType.startsWith('image/') ||
              item.contentType === 'application/pdf' ||
              item.contentType === 'text/plain';

            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {renderIcon(item.contentType)}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                        {item.fileName}
                      </span>
                      {getRoleBadge(item.uploadedByRole)}
                      {item.categoryLabel && (
                        <span className="text-[11px] text-slate-600 dark:text-slate-300">
                          · {item.categoryLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Uploaded by {item.uploadedByName} · {formatEvidenceBytes(item.sizeBytes)} ·{' '}
                      {new Date(item.createdAtIso).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 no-print shrink-0">
                  {canPreview && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePreview(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Eye className="w-3 h-3" />
                      )}
                      View
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDownload(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" />
                    Download
                  </button>
                  {canRemove && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(item)}
                      className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md transition-colors disabled:opacity-50"
                      aria-label={`Remove ${item.fileName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Inline Evidence Preview Modal */}
      {previewData && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {previewData.item.fileName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Uploaded by {previewData.item.uploadedByName} ({previewData.item.uploadedByRole})
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewData.objectUrl);
                  setPreviewData(null);
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 bg-slate-100 dark:bg-slate-950 flex items-center justify-center">
              {previewData.item.contentType.startsWith('image/') ? (
                <img
                  src={previewData.objectUrl}
                  alt={previewData.item.fileName}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[70vh] rounded-lg object-contain"
                />
              ) : (
                <iframe
                  src={previewData.objectUrl}
                  title={previewData.item.fileName}
                  className="w-full h-[68vh] rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
