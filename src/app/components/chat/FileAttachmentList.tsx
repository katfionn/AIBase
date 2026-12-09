import { X, FileText, Image, File as FileIcon, Music, Video } from 'lucide-react';

export interface FileAttachmentData {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  uploadProgress?: number;
}

interface FileAttachmentListProps {
  attachments: FileAttachmentData[];
  onRemove: (id: string) => void;
}

const getFileIcon = (type: string) => {
  if (type.startsWith('image/')) return <Image className="w-4 h-4" />;
  if (type.startsWith('video/')) return <Video className="w-4 h-4" />;
  if (type.startsWith('audio/')) return <Music className="w-4 h-4" />;
  if (type.includes('pdf') || type.includes('document'))
    return <FileText className="w-4 h-4" />;
  return <FileIcon className="w-4 h-4" />;
};

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
};

export function FileAttachmentList({
  attachments,
  onRemove,
}: FileAttachmentListProps) {
  if (attachments.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {attachments.map((attachment) => (
        <div
          key={attachment.id}
          className="flex items-center gap-2 pl-3 pr-2 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg group hover:bg-white/[0.06] transition-colors"
        >
          {/* File Icon */}
          <div className="text-blue-400 flex-shrink-0">
            {getFileIcon(attachment.type)}
          </div>

          {/* File Info */}
          <div className="flex-1 min-w-0">
            <p className="text-sm text-white truncate max-w-[200px]">
              {attachment.name}
            </p>
            <div className="flex items-center gap-2">
              <p className="text-xs text-white/40">
                {formatFileSize(attachment.size)}
              </p>

              {/* Upload Progress */}
              {attachment.uploadProgress !== undefined &&
                attachment.uploadProgress < 100 && (
                  <>
                    <span className="text-white/40">·</span>
                    <div className="flex items-center gap-1">
                      <div className="w-16 h-1 bg-white/[0.08] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-500 transition-all duration-300"
                          style={{ width: `${attachment.uploadProgress}%` }}
                        />
                      </div>
                      <span className="text-xs text-white/40">
                        {attachment.uploadProgress}%
                      </span>
                    </div>
                  </>
                )}
            </div>
          </div>

          {/* Remove Button */}
          <button
            onClick={() => onRemove(attachment.id)}
            className="p-1 rounded hover:bg-white/[0.08] text-white/40 hover:text-white transition-colors"
            aria-label={`移除 ${attachment.name}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
