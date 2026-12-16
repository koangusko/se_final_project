import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import {
  CreateSessionsInput,
  SCHEDULE_END_TIME,
  SCHEDULE_START_TIME,
  SCHEDULE_STEP_MINUTES,
  semesterDates,
  type SessionDto,
} from "@class/shared/scheduling";
import { formatDate, taipeiParts, todayInTaipei, toInstant } from "@class/shared/time";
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
import { activeRoomsQuery, schedulingKey, semesterQuery } from "./queries.ts";
import { roomLabel } from "./roomLabel.ts";

export function SessionFormDialog({
  courseId,
  preferredRoom,
  session,
  onClose,
}: {
  courseId: string;
  preferredRoom?: string;
  session?: SessionDto;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const rooms = useQuery(activeRoomsQuery);
  const formRef = useRef<HTMLFormElement>(null);
  const initialStart = session ? taipeiParts(session.startsAt) : null;
  const [date, setDate] = useState(initialStart?.date ?? todayInTaipei());
  const [startTime, setStartTime] = useState(initialStart?.time ?? "09:00");
  const [endTime, setEndTime] = useState(session ? taipeiParts(session.endsAt).time : "10:00");
  const [selectedRoom, setSelectedRoom] = useState(
    session ? (session.room?.id ?? "") : "preferred",
  );
  const [repeat, setRepeat] = useState<"semester" | "weeks" | "once">("semester");
  const [repeatWeeks, setRepeatWeeks] = useState("2");
  const semester = useQuery({ ...semesterQuery(date), enabled: !session && date !== "" });
  const semesterDays =
    semester.data && date
      ? semesterDates(semester.data, taipeiParts(toInstant(date, "12:00")).weekday, date)
      : [];
  const [note, setNote] = useState(session?.note ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async (input: CreateSessionsInput) => {
      if (session) {
        const { roomId } = input;
        await unwrap(
          api.scheduling.sessions[":id"].$patch({
            param: { id: session.id },
            json: {
              date: input.date,
              startTime: input.startTime,
              endTime: input.endTime,
              note: input.note,
              ...(roomId === (session.room?.id ?? null) ? {} : { roomId }),
            },
          }),
        );
        return;
      }
      await unwrap(
        api.scheduling.courses[":id"].sessions.$post({ param: { id: courseId }, json: input }),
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
    const input = CreateSessionsInput.safeParse({
      date,
      startTime,
      endTime,
      repeatWeeks: repeat === "weeks" ? Number(repeatWeeks) : 1,
      wholeSemester: repeat === "semester",
      note,
      roomId: selectedRoom === "preferred" ? undefined : selectedRoom || null,
    });
    if (!input.success) {
      setErrors(
        Object.fromEntries(
          input.error.issues.map((issue) => [issue.path.join("."), issue.message]),
        ),
      );
      revealFirstError(formRef.current);
      return;
    }
    setErrors({});
    save.mutate(input.data);
  }

  const timeProps = {
    type: "time",
    min: SCHEDULE_START_TIME,
    max: SCHEDULE_END_TIME,
    step: SCHEDULE_STEP_MINUTES * 60,
  };
  const existingRoom = session?.room;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={session ? "編輯時段" : "新增時段"}
    >
      <form ref={formRef} onSubmit={submit} className="space-y-4" noValidate>
        <Field label="日期" required error={errors.date}>
          {(props) => (
            <Input
              {...props}
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="開始時間" required error={errors.startTime}>
            {(props) => (
              <Input
                {...props}
                {...timeProps}
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
              />
            )}
          </Field>
          <Field label="結束時間" required error={errors.endTime}>
            {(props) => (
              <Input
                {...props}
                {...timeProps}
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="教室" error={errors.roomId}>
          {(props) => (
            <Select
              {...props}
              disabled={!rooms.data}
              value={selectedRoom}
              onChange={(event) => setSelectedRoom(event.target.value)}
            >
              {!session && (
                <option value="preferred">
                  {preferredRoom ? `使用希望的教室（${preferredRoom}）` : "使用課程設定"}
                </option>
              )}
              <option value="">未指定</option>
              {existingRoom && !rooms.data?.some((room) => room.id === existingRoom.id) && (
                <option value={existingRoom.id}>
                  {existingRoom.code} {existingRoom.name}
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
        {!session && (
          <Field
            label="重複"
            error={errors.wholeSemester}
            hint={
              repeat !== "semester"
                ? undefined
                : semester.isPending
                  ? "正在讀取學期行事曆"
                  : semester.data && semesterDays.length > 0
                    ? `每週一次到 ${formatDate(semester.data.classEnd)}，共 ${semesterDays.length} 次，停課日自動跳過`
                    : "這個日期之後沒有登錄的學期，請改用「每週，指定次數」"
            }
          >
            {(props) => (
              <Select
                {...props}
                value={repeat}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "semester" || value === "weeks" || value === "once") {
                    setRepeat(value);
                  }
                }}
              >
                <option value="semester">每週，到學期結束</option>
                <option value="weeks">每週，指定次數</option>
                <option value="once">只有這一次</option>
              </Select>
            )}
          </Field>
        )}
        {!session && repeat === "weeks" && (
          <Field label="重複次數" hint="包含第一次上課，最多 18 次" error={errors.repeatWeeks}>
            {(props) => (
              <Input
                {...props}
                type="number"
                min={1}
                max={18}
                value={repeatWeeks}
                onChange={(event) => setRepeatWeeks(event.target.value)}
              />
            )}
          </Field>
        )}
        <Field label="備註" error={errors.note}>
          {(props) => (
            <Textarea {...props} value={note} onChange={(event) => setNote(event.target.value)} />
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
