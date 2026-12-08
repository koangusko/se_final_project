import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { CourseInput, type CourseDto } from "@class/shared/scheduling";
import {
  Button,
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
import { bookableRoomsQuery, schedulingKey } from "./queries.ts";
import { roomLabel } from "./roomLabel.ts";

export function CourseFormDialog({ course, onClose }: { course?: CourseDto; onClose: () => void }) {
  const qc = useQueryClient();
  const rooms = useQuery(bookableRoomsQuery);
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(course?.name ?? "");
  const [code, setCode] = useState(course?.code ?? "");
  const [selectedRoomId, setSelectedRoomId] = useState(course?.preferredRoom?.id ?? "");
  const [description, setDescription] = useState(course?.description ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (input: CourseInput) => {
      if (!course) return unwrap(api.scheduling.courses.$post({ json: input }));
      const { preferredRoomId, ...fields } = input;
      return unwrap(
        api.scheduling.courses[":id"].$patch({
          param: { id: course.id },
          json: {
            ...fields,
            ...(preferredRoomId === (course.preferredRoom?.id ?? null) ? {} : { preferredRoomId }),
          },
        }),
      );
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: schedulingKey });
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "VALIDATION") {
        setErrors(fieldErrors(error.details));
        revealFirstError(formRef.current);
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.reset();
    const parsed = CourseInput.safeParse({
      name,
      code: code.trim() || null,
      preferredRoomId: selectedRoomId || null,
      description,
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]),
        ),
      );
      revealFirstError(formRef.current);
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={course ? "編輯課程" : "新增課程"}
    >
      <form ref={formRef} onSubmit={submit} className="space-y-4" noValidate>
        <Field label="課名" required error={errors.name}>
          {(props) => (
            <Input {...props} value={name} onChange={(event) => setName(event.target.value)} />
          )}
        </Field>
        <Field label="課號" error={errors.code}>
          {(props) => (
            <Input {...props} value={code} onChange={(event) => setCode(event.target.value)} />
          )}
        </Field>
        <Field label="希望的教室" error={errors.preferredRoomId}>
          {(props) => (
            <Select
              {...props}
              value={selectedRoomId}
              onChange={(event) => setSelectedRoomId(event.target.value)}
              disabled={!rooms.data}
            >
              <option value="">未指定</option>
              {course?.preferredRoom &&
                !rooms.data?.some((room) => room.id === course.preferredRoom?.id) && (
                  <option value={course.preferredRoom.id}>
                    {course.preferredRoom.code} {course.preferredRoom.name}
                  </option>
                )}
              {rooms.data?.map((room) => (
                <option key={room.id} value={room.id}>
                  {roomLabel(room)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <InlineError error={rooms.error} />
        <Field label="說明" error={errors.description}>
          {(props) => (
            <Textarea
              {...props}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
        {Object.keys(errors).length === 0 && <InlineError error={save.error} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>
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
