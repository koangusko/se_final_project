import { useEffect, useState } from "react";
import { Button } from "../../components/ui/index.ts";

/** 複製文字；複製後按鈕文字短暫變成「已複製」 */
export function CopyButton({ text, label = "複製" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
    >
      {copied ? "已複製" : label}
    </Button>
  );
}

/** 一行指令或網址，旁邊有複製按鈕 */
export function CopyLine({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-control bg-surface-muted py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 overflow-x-auto text-sm whitespace-nowrap">{text}</code>
      <CopyButton text={text} />
    </div>
  );
}
