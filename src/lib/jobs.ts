import type { DocumentMeta, JobProgressEvent, ProviderKind } from "@/types/ipc";

export interface ActiveDocumentJob {
  jobId: string;
  meta: DocumentMeta;
  sourceLang: string;
  targetLang: string;
  provider: ProviderKind;
  progress: JobProgressEvent;
  startedAt: number;
  error?: string;
}
