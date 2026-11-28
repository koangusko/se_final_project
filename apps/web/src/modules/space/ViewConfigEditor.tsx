/**
 * 管理頁的 3D 顯示設定（S7）：預覽 + 調整，存到 PATCH /media/:id。
 * 3D 格局：水平轉向、天花板切割高度、預設視角（或自動視角）。
 * 3D 實景：旋轉三軸、高度、縮放、預設視角。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  MeshViewConfig,
  SplatViewConfig,
  type RoomMediaDto,
  type UpdateMediaInput,
} from "@class/shared/space";
import { Button, Checkbox, Field, InlineError, Input } from "../../components/ui/index.ts";
import { api, unwrap } from "../../lib/api.ts";
import { GeneratePanoramaButton } from "./GeneratePanoramaButton.tsx";
import { MeshViewer } from "./MeshViewer.tsx";
import { SplatViewer } from "./SplatViewer.tsx";
import type { ViewerHandle } from "./viewer-handle.ts";

function useSaveConfig(mediaId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: UpdateMediaInput) =>
      unwrap(api.space.media[":mediaId"].$patch({ param: { mediaId }, json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["space", "rooms"] }),
  });
}

function NumberInput({
  label,
  value,
  step,
  min,
  max,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  step: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      {(p) => (
        <Input
          {...p}
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          max={max}
          value={Number.isFinite(value) ? value : ""}
          disabled={disabled}
          onChange={(e) => {
            const v = e.target.valueAsNumber;
            if (Number.isFinite(v)) onChange(v);
          }}
        />
      )}
    </Field>
  );
}

export function MeshConfigEditor({ media, label }: { media: RoomMediaDto; label: string }) {
  const saved = media.meshConfig ?? MeshViewConfig.parse({});
  const [draft, setDraft] = useState(saved);
  const handle = useRef<ViewerHandle | null>(null);
  const save = useSaveConfig(media.id);
  const [lastCut, setLastCut] = useState(saved.ceilingCut ?? 2.4);

  // 預覽用草稿的轉向/天花板，相機用已存的（存了新視角才重擺）
  const preview = {
    ...draft,
    cameraPosition: saved.cameraPosition,
    cameraTarget: saved.cameraTarget,
  };
  const dirty = draft.rotationY !== saved.rotationY || draft.ceilingCut !== saved.ceilingCut;

  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      <MeshViewer url={media.url} config={preview} label={label} handleRef={handle} />
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberInput
          label="水平轉向（度）"
          value={draft.rotationY}
          step={5}
          min={-360}
          max={360}
          onChange={(rotationY) => setDraft({ ...draft, rotationY })}
        />
        <div className="space-y-1">
          <NumberInput
            label="天花板切割高度（公尺）"
            value={draft.ceilingCut ?? lastCut}
            step={0.1}
            min={0.5}
            max={20}
            disabled={draft.ceilingCut === null}
            onChange={(ceilingCut) => {
              setLastCut(ceilingCut);
              setDraft({ ...draft, ceilingCut });
            }}
          />
          <Checkbox
            label="不切天花板"
            checked={draft.ceilingCut === null}
            onChange={(e) => setDraft({ ...draft, ceilingCut: e.target.checked ? null : lastCut })}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => save.mutate({ meshConfig: draft })}
          disabled={!dirty}
          loading={save.isPending}
        >
          儲存設定
        </Button>
        <Button
          variant="secondary"
          disabled={save.isPending}
          onClick={() => {
            const view = handle.current?.getView();
            if (view) save.mutate({ meshConfig: { ...draft, ...view } });
          }}
        >
          把目前視角存成預設
        </Button>
        <GeneratePanoramaButton roomId={media.roomId} handleRef={handle} />
        {saved.cameraPosition && (
          <Button
            variant="ghost"
            disabled={save.isPending}
            onClick={() =>
              save.mutate({ meshConfig: { ...draft, cameraPosition: null, cameraTarget: null } })
            }
          >
            改回自動視角
          </Button>
        )}
      </div>
      <p className="text-xs text-ink-muted">
        {saved.cameraPosition ? "目前使用存好的預設視角。" : "目前使用自動視角（從斜上方看整間）。"}
      </p>
      <InlineError error={save.error} />
    </div>
  );
}

export function SplatConfigEditor({ media, label }: { media: RoomMediaDto; label: string }) {
  const saved = media.viewConfig ?? SplatViewConfig.parse({});
  const [draft, setDraft] = useState(saved);
  const handle = useRef<ViewerHandle | null>(null);
  const save = useSaveConfig(media.id);
  const preview = {
    ...draft,
    cameraPosition: saved.cameraPosition,
    cameraTarget: saved.cameraTarget,
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const setRotation = (i: 0 | 1 | 2, v: number) => {
    const rotation: [number, number, number] = [...draft.rotation];
    rotation[i] = v;
    setDraft({ ...draft, rotation });
  };

  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      <SplatViewer url={media.url} config={preview} label={label} handleRef={handle} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <NumberInput
          label="旋轉 X（度）"
          value={draft.rotation[0]}
          step={5}
          onChange={(v) => setRotation(0, v)}
        />
        <NumberInput
          label="旋轉 Y（度）"
          value={draft.rotation[1]}
          step={5}
          onChange={(v) => setRotation(1, v)}
        />
        <NumberInput
          label="旋轉 Z（度）"
          value={draft.rotation[2]}
          step={5}
          onChange={(v) => setRotation(2, v)}
        />
        <NumberInput
          label="高度（公尺）"
          value={draft.position[1]}
          step={0.1}
          onChange={(y) =>
            setDraft({ ...draft, position: [draft.position[0], y, draft.position[2]] })
          }
        />
        <NumberInput
          label="縮放"
          value={draft.scale}
          step={0.1}
          min={0.01}
          onChange={(scale) => scale > 0 && setDraft({ ...draft, scale })}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => save.mutate({ viewConfig: draft })}
          disabled={!dirty}
          loading={save.isPending}
        >
          儲存設定
        </Button>
        <Button
          variant="secondary"
          disabled={save.isPending}
          onClick={() => {
            const view = handle.current?.getView();
            if (view) save.mutate({ viewConfig: { ...draft, ...view } });
          }}
        >
          把目前視角存成預設
        </Button>
        <GeneratePanoramaButton roomId={media.roomId} handleRef={handle} />
      </div>
      <InlineError error={save.error} />
    </div>
  );
}
