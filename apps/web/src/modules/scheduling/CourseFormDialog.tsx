import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState, type FormEvent } from "react";
import {
  CourseInput,
  SCHEDULE_END_TIME,
  SCHEDULE_START_TIME,
  SCHEDULE_STEP_MINUTES,
  semesterDates,
  type CourseDto,
} from "@class/shared/scheduling";
import { formatDate, todayInTaipei, weekdayLabel } from "@class/shared/time";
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
import { activeRoomsQuery, bookableRoomsQuery, schedulingKey, semesterQuery } from "./queries.ts";
import { roomLabel } from "./roomLabel.ts";

export function CourseFormDialog({ course, onClose }: { course?: CourseDto; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const rooms = useQuery(bookableRoomsQuery);
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(course?.name ?? "");
  const [code, setCode] = useState(course?.code ?? "");
  const [selectedRoomId, setSelectedRoomId] = useState(course?.preferredRoom?.id ?? "");
  const [description, setDescription] = useState(course?.description ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  // 每週固定時段（只在新增時出現）：星期沒選的列不送出
  const [slots, setSlots] = useState<WeeklySlotDraft[]>([emptySlot()]);
  const today = todayInTaipei();
  const semester = useQuery({ ...semesterQuery(today), enabled: !course });
  const allRooms = useQuery({ ...activeRoomsQuery, enabled: !course });
  const updateSlot = (index: number, patch: Partial<WeeklySlotDraft>) =>
    setSlots((list) =>
      list.map((slot, i) => (i === index ? Object.assign({}, slot, patch) : slot)),
    );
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
    onSuccess: async (data) => {
      await qc.invalidateQueries({ queryKey: schedulingKey });
      onClose();
      if (!course) {
        await navigate({
          to: "/scheduling/courses/$courseId",
          params: { courseId: data.course.id },
        });
      }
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
      weekly: course
        ? []
        : slots
            .filter((slot) => slot.weekday !== "")
            .map((slot) => ({
              weekday: Number(slot.weekday),
              startTime: slot.startTime,
              endTime: slot.endTime,
              roomId: slot.roomId === "preferred" ? undefined : slot.roomId || null,
            })),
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
        {!course && (
          <fieldset className="m-0 min-w-0 space-y-3 rounded-control border border-line p-3">
            <legend className="px-1 text-sm font-semibold">每週上課時間</legend>
            <p className="text-sm text-ink-muted">
              {semester.data
                ? `整學期每週固定上課的時段：從今天起每週一次到 ${formatDate(semester.data.classEnd)}，停課日自動跳過。`
                : semester.isPending
                  ? "正在讀取學期行事曆"
                  : "還沒有登錄這學期的行事曆，儲存後請到課程頁新增時段。"}
              不是每週固定上課就把星期留空，之後在課程頁新增時段。
            </p>
            {slots.map((slot, index) => {
              const count =
                semester.data && slot.weekday !== ""
                  ? semesterDates(semester.data, Number(slot.weekday), today).length
                  : null;
              const prefix = `weekly.${index}`;
              return (
                <div
                  key={slot.key}
                  className="space-y-2 border-t border-line pt-3 first:border-0 first:pt-0"
                >
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[6rem_1fr_1fr]">
                    <Field label="星期" error={errors[`${prefix}.weekday`]}>
                      {(props) => (
                        <Select
                          {...props}
                          value={slot.weekday}
                          onChange={(event) => updateSlot(index, { weekday: event.target.value })}
                        >
                          <option value="">不設定</option>
                          {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                            <option key={day} value={day}>
                              週{weekdayLabel(day)}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="開始" error={errors[`${prefix}.startTime`]}>
                      {(props) => (
                        <Input
                          {...props}
                          {...timeProps}
                          value={slot.startTime}
                          onChange={(event) => updateSlot(index, { startTime: event.target.value })}
                        />
                      )}
                    </Field>
                    <Field label="結束" error={errors[`${prefix}.endTime`]}>
                      {(props) => (
                        <Input
                          {...props}
                          {...timeProps}
                          value={slot.endTime}
                          onChange={(event) => updateSlot(index, { endTime: event.target.value })}
                        />
                      )}
                    </Field>
                  </div>
                  <Field label="教室" error={errors[`${prefix}.roomId`]}>
                    {(props) => (
                      <Select
                        {...props}
                        value={slot.roomId}
                        disabled={!allRooms.data}
                        onChange={(event) => updateSlot(index, { roomId: event.target.value })}
                      >
                        <option value="preferred">同希望的教室</option>
                        <option value="">未指定</option>
                        {allRooms.data?.map((room) => (
                          <option key={room.id} value={room.id}>
                            {roomLabel(room)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm text-ink-muted">
                      {count === null ? "" : `共 ${count} 次`}
                    </p>
                    {slots.length > 1 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSlots((list) => list.filter((_, i) => i !== index))}
                      >
                        移除這個時段
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {slots.length < 7 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSlots((list) => [...list, emptySlot()])}
              >
                再加一個每週時段
              </Button>
            )}
            {errors.weekly && <p className="text-sm text-danger">{errors.weekly}</p>}
            <InlineError error={allRooms.error} />
          </fieldset>
        )}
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

interface WeeklySlotDraft {
  key: string;
  /** "" 表示不設定 */
  weekday: string;
  startTime: string;
  endTime: string;
  /** "preferred"：同希望的教室；""：未指定 */
  roomId: string;
}

const emptySlot = (): WeeklySlotDraft => ({
  key: crypto.randomUUID(),
  weekday: "",
  startTime: "09:10",
  endTime: "11:00",
  roomId: "preferred",
});

const timeProps = {
  type: "time",
  min: SCHEDULE_START_TIME,
  max: SCHEDULE_END_TIME,
  step: SCHEDULE_STEP_MINUTES * 60,
};
