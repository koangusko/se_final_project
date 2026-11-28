/** 從 3D 模型目前的相機位置產生全景圖並上傳（S8） */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type RefObject } from "react";
import { Button, InlineError } from "../../components/ui/index.ts";
import { api, ApiError, uploadFile } from "../../lib/api.ts";
import { cubeToEquirectJpeg } from "./cube-to-equirect.ts";
import type { ViewerHandle } from "./viewer-handle.ts";

const CUBE_SIZE = 1024;

export function GeneratePanoramaButton({
  roomId,
  handleRef,
}: {
  roomId: string;
  handleRef: RefObject<ViewerHandle | null>;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<string | null>(null);

  const generate = useMutation({
    mutationFn: async () => {
      const handle = handleRef.current;
      if (!handle) throw new ApiError(400, "VALIDATION", "3D 模型還在載入，請稍候再試");
      setStatus("產生中");
      const capture = await handle.captureCube(CUBE_SIZE);
      let blob: Blob;
      try {
        blob = await cubeToEquirectJpeg(capture);
      } finally {
        capture.dispose();
      }
      const path = api.space.rooms[":id"].media.$path({
        param: { id: roomId },
        query: { kind: "panorama", caption: "從 3D 模型產生", filename: "generated.jpg" },
      });
      await uploadFile(`/api${path}`, blob, {
        onProgress: (r) => setStatus(`上傳中 ${Math.round(r * 100)}%`),
      });
      await qc.invalidateQueries({ queryKey: ["space", "rooms"] });
    },
    onSettled: () => setStatus(null),
  });

  return (
    <div className="space-y-2">
      <Button variant="secondary" loading={generate.isPending} onClick={() => generate.mutate()}>
        {status ?? "從這個位置產生全景"}
      </Button>
      <p className="text-xs text-ink-muted">
        以目前相機的位置為中心拍一張 360 全景，存到「360 全景」。先在 3D 裡走到房間中央再按。
      </p>
      <InlineError error={generate.error} />
    </div>
  );
}
