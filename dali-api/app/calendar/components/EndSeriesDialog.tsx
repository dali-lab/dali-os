import { SkeletonText } from "~/components/ui/Skeleton";
import { useEffect, useState } from "react";
import { useRevalidator } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { Radio } from "~/components/ui/Radio";
import { useToast } from "~/components/ui/toast";
import { choiceDetail } from "~/calendar/lib/end-series-copy";
import type { EndChoicePreview, EndSeriesPreview } from "~/calendar/lib/series-end";

type Choice = EndChoicePreview["choice"];

export function EndSeriesDialog({ meetingId, onClose }: { meetingId: string; onClose: () => void }) {
  const toast = useToast();
  const revalidator = useRevalidator();
  const [preview, setPreview] = useState<EndSeriesPreview | null>(null);
  const [choice, setChoice] = useState<Choice>("term");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const query = date ? `?date=${encodeURIComponent(date)}` : "";
    fetch(`/api/scheduled-meetings/${meetingId}/end-series${query}`, { credentials: "include" })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) return setError(json.error ?? "Could not load this series");
        setPreview(json);
        setChoice((current) => (current === "term" && !json.termCode ? "today" : current));
      })
      .catch(() => !cancelled && setError("Network error"));
    return () => {
      cancelled = true;
    };
  }, [meetingId, date]);

  const option = (c: Choice) => preview?.options.find((o) => o.choice === c);
  const selected = option(choice);
  const canSubmit = !!preview && !saving && !!selected && !selected.nothingToEnd && (choice !== "date" || !!date);

  async function submit() {
    setSaving(true);
    try {
      const res = await fetch(`/api/scheduled-meetings/${meetingId}/end-series`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice, date: choice === "date" ? date : undefined }),
      });
      const json = await res.json();
      if (!res.ok) return setError(json.error ?? "Could not end this series");
      toast.success("Series ended.");
      revalidator.revalidate();
      onClose();
    } catch {
      setError("Network error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open labelledBy="end-series-title" onClose={onClose}>
      <ModalHeader
        titleId="end-series-title"
        title={preview ? `End ${preview.title}` : "End series"}
        subtitle={preview ? `${preview.repeatLabel} since ${preview.sinceLabel}` : undefined}
        onClose={onClose}
      />
      {!preview ? (
        error ? <p className="text-sm text-destructive">{error}</p> : <SkeletonText lines={3} label="Loading series" />
      ) : (
        <div className="flex flex-col gap-3">
          {preview.termCode && (
            <Radio
              name="end-choice"
              checked={choice === "term"}
              onChange={() => setChoice("term")}
              label={`After the last meeting of ${preview.termCode}`}
              description={choiceDetail(option("term"))}
            />
          )}
          <Radio
            name="end-choice"
            checked={choice === "today"}
            onChange={() => setChoice("today")}
            label="After today"
            description={choiceDetail(option("today"), "Nothing after today stays on the calendar.")}
          />
          <Radio
            name="end-choice"
            checked={choice === "date"}
            onChange={() => setChoice("date")}
            label="On a date"
            description={choice === "date" ? choiceDetail(option("date")) : undefined}
          />
          {choice === "date" && (
            <DateField mode="date" value={date} onChange={setDate} className="w-full" ariaLabel="End date" />
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Meetings that already happened keep their notes, recordings and attendance. Later meetings come off the
            calendar for all {preview.guestCount} guests, in Google Calendar too.
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      )}
      <ModalFooter onCancel={onClose}>
        <Button pending={saving} disabled={!canSubmit} onClick={() => void submit()}>
          End series
        </Button>
      </ModalFooter>
    </Modal>
  );
}
