import { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import { Loader2 } from "lucide-react";
import { readBinaryFile } from "@/lib/ipc";

export function DocxPreview({ previewPath }: { previewPath: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function render() {
      setLoading(true);
      setError(null);
      try {
        const bytes = await readBinaryFile(previewPath);
        if (cancelled || !containerRef.current) return;
        containerRef.current.innerHTML = "";
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        await renderAsync(copy.buffer, containerRef.current, undefined, {
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          breakPages: true,
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void render();
    return () => {
      cancelled = true;
    };
  }, [previewPath]);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 text-xs text-zinc-500">Word 渲染引擎 · docx-preview</div>
      {loading && (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在渲染 Word 排版...
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-800">
          Word 预览加载失败：{error}
        </div>
      )}
      <div
        ref={containerRef}
        className="flex-1 overflow-auto rounded-xl border border-zinc-200/80 bg-white p-4 shadow-xs"
      />
    </div>
  );
}
