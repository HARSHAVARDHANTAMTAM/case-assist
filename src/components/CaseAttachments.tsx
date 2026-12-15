import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  ATTACHMENT_LIMITS,
  type CaseAttachment,
  type ComplaintRecord,
  type UserProfile,
  type UserRole,
} from '../types/case';
import {
  deleteComplaintAttachment,
  uploadComplaintAttachment,
} from '../services/firestoreService';

interface CaseAttachmentsProps {
  complaint: ComplaintRecord;
  user: User;
  profile: UserProfile;
  effectiveRole: UserRole;
  attachments: CaseAttachment[];
  loading: boolean;
  onAttachmentsChanged: () => Promise<void>;
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(ts?: { seconds: number; nanoseconds: number } | null): string {
  if (!ts || typeof ts.seconds !== 'number') return 'Just now';
  return new Date(ts.seconds * 1000).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const CaseAttachments: React.FC<CaseAttachmentsProps> = ({
  complaint,
  user,
  profile,
  effectiveRole,
  attachments,
  loading,
  onAttachmentsChanged,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  const isTerminal =
    complaint.status === 'Resolved' ||
    complaint.status === 'Closed' ||
    complaint.status === 'Withdrawn';
  const canUpload = !isTerminal || profile.role === 'admin';

  const processFile = async (file: File) => {
    setErrorMsg(null);
    if (
      !ATTACHMENT_LIMITS.allowedContentTypes.includes(
        file.type as (typeof ATTACHMENT_LIMITS.allowedContentTypes)[number]
      )
    ) {
      setErrorMsg(
        'Unsupported file type. Allowed formats: JPG, PNG, WebP, PDF, TXT, DOC, or DOCX.'
      );
      return;
    }
    if (file.size <= 0 || file.size > ATTACHMENT_LIMITS.maxSizeBytes) {
      setErrorMsg('File exceeds the 10 MB maximum upload limit.');
      return;
    }

    setUploadingFileName(file.name);
    setUploadProgress(0);
    try {
      const uploaderRole: UserRole =
        profile.role === 'admin' ? effectiveRole : profile.role;
      await uploadComplaintAttachment(
        complaint,
        user,
        profile,
        uploaderRole,
        file,
        (pct) => setUploadProgress(pct)
      );
      await onAttachmentsChanged();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to upload file to Firebase Storage.';
      setErrorMsg(
        msg.includes('storage/unauthorized')
          ? !user.emailVerified
            ? 'Please verify your email address (click "Verify Email" in the top bar) before uploading evidence attachments.'
            : 'Firebase Storage permission denied. Ensure Storage is enabled and storage.rules are deployed for this project.'
          : msg
      );
    } finally {
      setUploadingFileName(null);
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!canUpload || uploadingFileName) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDelete = async (attachment: CaseAttachment) => {
    setErrorMsg(null);
    setDeletingId(attachment.id);
    try {
      await deleteComplaintAttachment(complaint.id, attachment);
      await onAttachmentsChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to remove attachment.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Paperclip className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Evidence & Case Documents ({attachments.length})
          </h3>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          JPG, PNG, WebP, PDF, DOC/DOCX · Max 10 MB
        </span>
      </div>

      {canUpload ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border border-dashed rounded-lg p-4 transition-colors ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.doc,.docx"
            onChange={handleFileChange}
            className="hidden"
            id={`case-attachment-input-${complaint.id}`}
          />
          {uploadingFileName ? (
            <div className="space-y-2 py-1">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200">
                <span className="flex items-center gap-2 truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">Uploading {uploadingFileName}</span>
                </span>
                <span className="font-mono-tabular shrink-0">{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 dark:bg-indigo-500 transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                <UploadCloud className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                <div>
                  <div className="font-medium text-slate-800 dark:text-slate-100">
                    Attach supporting photos, screenshots, receipts, or notices
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Drag and drop a file here, or select from your device.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
              >
                Upload File
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2.5">
          Uploads are locked because this case is marked {complaint.status}.
        </div>
      )}

      {errorMsg && (
        <div className="text-xs text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg px-3.5 py-2.5">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
          Loading attachments...
        </div>
      ) : attachments.length === 0 ? (
        <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
          No evidence files linked to this complaint yet.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {attachments.map((att) => {
            const safeUrl = isSafeHttpsUrl(att.url);
            const isImage = att.contentType.startsWith('image/');
            const canDelete =
              profile.role === 'admin' ||
              (!isTerminal && att.uploadedBy === user.uid);

            return (
              <div
                key={att.id}
                className="py-3 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
                    {isImage && safeUrl && !brokenThumbs[att.id] ? (
                      <img
                        src={att.url}
                        alt={att.fileName}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenThumbs((prev) => ({ ...prev, [att.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : isImage ? (
                      <ImageIcon className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {att.fileName}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      <span className="font-mono-tabular">
                        {formatFileSize(att.sizeBytes)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {att.uploadedByName} ({att.uploadedByRole})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDate(att.createdAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {safeUrl && (
                    <a
                      href={att.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                    >
                      View
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      disabled={deletingId === att.id}
                      onClick={() => void handleDelete(att)}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 border border-slate-200 dark:border-slate-700 rounded-md hover:border-red-200 dark:hover:border-red-800 disabled:opacity-45 transition-colors"
                      aria-label={`Remove ${att.fileName}`}
                    >
                      {deletingId === att.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
