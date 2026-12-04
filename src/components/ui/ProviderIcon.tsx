import type { ProviderKind } from "@/types/ipc";
import { cn } from "@/lib/utils";

/**
 * Authentic, crisp vector brand marks for each supported AI translation provider.
 * - chatgpt_oauth / openai: OpenAI hex-blossom geometric mark
 * - gemini: Google Gemini 4-point star mark
 * - local_openai: Local inference server / neural node mark (Ollama / LM Studio / vLLM)
 */
export function ProviderIcon({
  provider,
  className,
  colored = true,
}: {
  provider: ProviderKind;
  className?: string;
  colored?: boolean;
}) {
  if (provider === "free_builtin") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={cn("h-4 w-4 shrink-0", className)}
      >
        <path
          d="M12 2.75L14.5 9.2L21.25 10L16.1 14.4L17.6 21.1L12 17.55L6.4 21.1L7.9 14.4L2.75 10L9.5 9.2L12 2.75Z"
          fill={colored ? "var(--color-verdigris-solid)" : "currentColor"}
        />
      </svg>
    );
  }

  if (provider === "offline_tiny") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={cn("h-4 w-4 shrink-0", className)}
      >
        <rect
          x="5"
          y="5"
          width="14"
          height="14"
          rx="3"
          stroke={colored ? "var(--color-lapis)" : "currentColor"}
          strokeWidth="1.8"
        />
        <rect
          x="9"
          y="9"
          width="6"
          height="6"
          rx="1.2"
          fill={colored ? "var(--color-lapis)" : "currentColor"}
        />
        <path
          d="M9 2.5V5M15 2.5V5M9 19V21.5M15 19V21.5M2.5 9H5M2.5 15H5M19 9H21.5M19 15H21.5"
          stroke={colored ? "var(--color-lapis)" : "currentColor"}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (provider === "gemini") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={cn("h-4 w-4 shrink-0", className)}
      >
        <defs>
          <linearGradient id="folio-gemini-grad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="55%" stopColor="#7B61FF" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
        <path
          d="M12 2C12 7.52 7.52 12 2 12C7.52 12 12 16.48 12 22C12 16.48 16.48 12 22 12C16.48 12 12 7.52 12 2Z"
          fill={colored ? "url(#folio-gemini-grad)" : "currentColor"}
        />
      </svg>
    );
  }

  if (provider === "custom_openai") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={cn("h-4 w-4 shrink-0", className)}
      >
        <path
          d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 1 0-7.07-7.07L10.7 5.23"
          stroke={colored ? "var(--color-lapis)" : "currentColor"}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M14 11a5 5 0 0 0-7.07 0l-2.12 2.12a5 5 0 1 0 7.07 7.07l1.42-1.42"
          stroke={colored ? "var(--color-verdigris-solid)" : "currentColor"}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (provider === "local_openai") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={cn("h-4 w-4 shrink-0", className)}
      >
        <rect
          x="3"
          y="4"
          width="18"
          height="16"
          rx="3"
          stroke={colored ? "var(--color-ochre-solid)" : "currentColor"}
          strokeWidth="1.8"
        />
        <path
          d="M7.5 10L10.5 12.5L7.5 15"
          stroke={colored ? "var(--color-ochre)" : "currentColor"}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13 15H16.5"
          stroke={colored ? "var(--color-ochre)" : "currentColor"}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // OpenAI / ChatGPT authentic hex-blossom knot
  const fill = colored
    ? provider === "chatgpt_oauth"
      ? "#10A37F"
      : "var(--color-ink)"
    : "currentColor";

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("h-4 w-4 shrink-0", className)}
    >
      <path
        fill={fill}
        d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365 2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z"
      />
    </svg>
  );
}
