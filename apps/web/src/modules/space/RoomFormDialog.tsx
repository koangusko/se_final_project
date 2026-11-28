/** 教室新增/編輯對話框（S3） */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import {
  ROOM_TYPE_LABELS,
  ROOM_TYPES,
  type FloorDto,
  type RoomDto,
  type RoomInput,
} from "@class/shared/space";
import {
  Button,
  Checkbox,
  Dialog,
  Field,
  fieldErrors,
  InlineError,
  Input,
  revealFirstError,
  Select,
  Textarea,
} from "../../components/ui/index.ts";
import { api, ApiError, unwrap } from "../../lib/api.ts";
import { floorLabel } from "./queries.ts";

/** 每行或以頓號、逗號分隔一項設備 */
const parseEquipment = (text: string) => [
  ...new Set(
    text
      .split(/[\n,，、]/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

/** 後端的欄位錯誤（例如 equipment.3）對到表單欄位 */
function formErrors(details: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors(details))) out[k.split(".")[0] ?? k] ??= v;
  return out;
}

export function RoomFormDialog({
  room,
  floors,
  onClose,
}: {
  /** null 是新增 */
  room: RoomDto | null;
  floors: FloorDto[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({
    code: room?.code ?? "",
    name: room?.name ?? "",
    floorId: room?.floorId ?? null,
    type: room?.type ?? "classroom",
    capacity: String(room?.capacity ?? ""),
    equipment: room?.equipment.join("\n") ?? "",
    description: room?.description ?? "",
    isBookable: room?.isBookable ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (input: RoomInput) =>
      room
        ? unwrap(api.space.rooms[":id"].$patch({ param: { id: room.id }, json: input }))
        : unwrap(api.space.rooms.$post({ json: input })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["space"] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError && (err.code === "VALIDATION" || err.code === "DUPLICATE")) {
        setErrors(formErrors(err.details));
        revealFirstError(formRef.current);
      }
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    const capacity = form.capacity.trim() === "" ? Number.NaN : Number(form.capacity);
    if (!Number.isInteger(capacity)) {
      setErrors({ capacity: "請填整數人數" });
      revealFirstError(formRef.current);
      return;
    }
    save.mutate({
      code: form.code,
      name: form.name,
      floorId: form.floorId,
      type: form.type,
      capacity,
      equipment: parseEquipment(form.equipment),
      description: form.description,
      isBookable: form.isBookable,
    });
  }

  const fieldError =
    save.error instanceof ApiError &&
    (save.error.code === "VALIDATION" || save.error.code === "DUPLICATE") &&
    Object.keys(errors).length > 0;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={room ? `編輯 ${room.code}` : "新增教室"}
    >
      <form ref={formRef} onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="代碼" required error={errors.code}>
            {(p) => (
              <Input
                {...p}
                value={form.code}
                placeholder="例：管101"
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            )}
          </Field>
          <Field label="名稱" required error={errors.name}>
            {(p) => (
              <Input
                {...p}
                value={form.name}
                placeholder="例：一般教室"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="樓層" error={errors.floorId}>
            {(p) => (
              <Select
                {...p}
                value={form.floorId ?? ""}
                onChange={(e) => setForm({ ...form, floorId: e.target.value || null })}
              >
                <option value="">未指定</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {floorLabel(f)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="類型" required error={errors.type}>
            {(p) => (
              <Select
                {...p}
                value={form.type}
                onChange={(e) =>
                  setForm({
                    ...form,
                    type: ROOM_TYPES.find((t) => t === e.target.value) ?? "other",
                  })
                }
              >
                {ROOM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ROOM_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="容納人數" required error={errors.capacity}>
            {(p) => (
              <Input
                {...p}
                type="number"
                inputMode="numeric"
                min={0}
                max={1000}
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
              />
            )}
          </Field>
        </div>
        <Field label="設備" hint="一行一項，或用頓號分隔" error={errors.equipment}>
          {(p) => (
            <Textarea
              {...p}
              value={form.equipment}
              placeholder={"投影機\n白板"}
              onChange={(e) => setForm({ ...form, equipment: e.target.value })}
            />
          )}
        </Field>
        <Field label="說明" error={errors.description}>
          {(p) => (
            <Textarea
              {...p}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          )}
        </Field>
        <Checkbox
          label="開放預約"
          checked={form.isBookable}
          onChange={(e) => setForm({ ...form, isBookable: e.target.checked })}
        />
        {/* 欄位錯誤顯示在欄位下方，其他錯誤顯示在按鈕上方 */}
        {!fieldError && <InlineError error={save.error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" loading={save.isPending}>
            儲存
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
