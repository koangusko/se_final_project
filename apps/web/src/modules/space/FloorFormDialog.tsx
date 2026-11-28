/** 樓層新增/編輯對話框（S4） */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import type { FloorDto, FloorInput } from "@class/shared/space";
import {
  Button,
  Dialog,
  Field,
  fieldErrors,
  InlineError,
  Input,
  revealFirstError,
} from "../../components/ui/index.ts";
import { api, ApiError, unwrap } from "../../lib/api.ts";

export function FloorFormDialog({
  floor,
  onClose,
}: {
  floor: FloorDto | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({
    building: floor?.building ?? "管理學院",
    level: String(floor?.level ?? ""),
    name: floor?.name ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (input: FloorInput) =>
      floor
        ? unwrap(api.space.floors[":id"].$patch({ param: { id: floor.id }, json: input }))
        : unwrap(api.space.floors.$post({ json: input })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["space"] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "VALIDATION") {
        setErrors(fieldErrors(err.details));
        revealFirstError(formRef.current);
      }
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    const level = form.level.trim() === "" ? Number.NaN : Number(form.level);
    if (!Number.isInteger(level)) {
      setErrors({ level: "樓層要是整數，地下一樓填 -1" });
      revealFirstError(formRef.current);
      return;
    }
    save.mutate({ building: form.building, level, name: form.name });
  }

  const showInline = !(save.error instanceof ApiError && save.error.code === "VALIDATION");

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={floor ? `編輯 ${floor.building} ${floor.name}` : "新增樓層"}
    >
      <form ref={formRef} onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="建築" required error={errors.building}>
          {(p) => (
            <Input
              {...p}
              value={form.building}
              onChange={(e) => setForm({ ...form, building: e.target.value })}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="樓層" required hint="地下一樓填 -1" error={errors.level}>
            {(p) => (
              <Input
                {...p}
                type="number"
                inputMode="numeric"
                min={-5}
                max={30}
                value={form.level}
                onChange={(e) => setForm({ ...form, level: e.target.value })}
              />
            )}
          </Field>
          <Field label="顯示名稱" required error={errors.name}>
            {(p) => (
              <Input
                {...p}
                value={form.name}
                placeholder="例：1F、B1"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
        </div>
        {showInline && <InlineError error={save.error} />}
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
