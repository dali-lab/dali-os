import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { ArrowRight, ImagePlus, Lock, Settings, Trash2 } from "lucide-react";
import type { StorySettings } from "~/blog/lib/blog-post.server";
import { DEFAULT_BLOG_COVER } from "~/blog/lib/blog-preview";
import { IMAGE_UPLOAD_ACCEPT, uploadEditorImage, uploadErrorMessage } from "~/components/doc";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Drawer } from "~/components/ui/Drawer";
import { TextArea } from "~/components/ui/TextArea";
import { Toggle } from "~/components/ui/Toggle";
import { useToast } from "~/components/ui/toast";
import { quoted } from "~/lib/confirm-copy";

export type StoryActionResult = { ok?: boolean; submitted?: boolean; error?: string };

/** Changes to a story go to its editor's address, from wherever they are made. */
export function useStorySubmit(postId: string) {
  const fetcher = useFetcher<StoryActionResult>();
  const toast = useToast();
  const handled = useRef<StoryActionResult | undefined>(undefined);
  useEffect(() => {
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || handled.current === data) return;
    handled.current = data;
    if (data.error) toast.error(data.error);
    else if (data.submitted) toast.success("Sent to the admins for review");
  }, [fetcher.state, fetcher.data, toast]);
  return {
    pending: fetcher.state !== "idle",
    submit: (data: Record<string, string>) => fetcher.submit(data, { method: "post", action: `/stories/write/${postId}` }),
  };
}

/** What the author and Core can do to a story, the same on its page and in its editor. */
export function StoryMenu({ post, viewLive = false }: { post: StorySettings; viewLive?: boolean }) {
  const { submit } = useStorySubmit(post.id);
  const dialog = useDialog();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const live = post.status === "published";

  async function remove() {
    const ok = await dialog.confirm({
      title: `Delete ${quoted(post.title, "this story")}?`,
      description: post.isPublic && live ? "It also comes off the DALI website." : undefined,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) submit({ intent: "delete" });
  }

  async function unpublish() {
    const ok = await dialog.confirm({
      title: `Unpublish ${quoted(post.title, "this story")}?`,
      description: `It goes back to a draft and comes off ${post.isPublic ? "Stories and the DALI website" : "Stories"}. You can publish it again.`,
      confirmLabel: "Unpublish",
    });
    if (ok) submit({ intent: "publish", published: "0" });
  }

  return (
    <>
      <PageBarMenuItems
        items={[
          viewLive && live && { group: "overflow", key: "view-live", label: "View live", icon: ArrowRight, to: `/stories/${post.id}` },
          { group: "contents", key: "settings", label: "Settings", icon: Settings, onSelect: () => setSettingsOpen(true) },
          live && { group: "end", key: "unpublish", label: "Unpublish", icon: Lock, safety: "asks", onSelect: () => void unpublish() },
          { group: "end", key: "delete", label: "Delete story", icon: Trash2, destructive: true, safety: "asks", onSelect: () => void remove() },
        ]}
      />
      {settingsOpen && <StorySettingsPanel post={post} onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

function StorySettingsPanel({ post, onClose }: { post: StorySettings; onClose: () => void }) {
  const { submit } = useStorySubmit(post.id);
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [summary, setSummary] = useState(post.summary);
  const savedSummary = useRef(post.summary);

  // Escape closes the panel without blurring the field, so closing saves too.
  function saveSummary() {
    const next = summary.trim();
    if (next === savedSummary.current) return;
    savedSummary.current = next;
    submit({ intent: "summary", summary: next });
  }

  async function pickCover(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      submit({ intent: "cover", url: await uploadEditorImage(file, toast.info) });
    } catch (err) {
      toast.error(uploadErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  const audienceNote = post.audienceLocked ? "Move back to a draft to change" : "Also on the DALI website";
  return (
    <Drawer
      open
      title="Settings"
      isDirty={false}
      onClose={() => {
        saveSummary();
        onClose();
      }}
    >
      <div className="os-form flex flex-col gap-5 px-6 pb-6">
        <div className="flex flex-col gap-1.5">
          <span className="os-field-label">Cover</span>
          <img src={post.coverImageUrl ?? DEFAULT_BLOG_COVER} alt="" className="aspect-[16/9] w-full rounded-os-item object-cover" />
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Button variant="secondary" pending={uploading} onClick={() => fileRef.current?.click()}>
              <ImagePlus className="size-icon" aria-hidden />
              Upload cover
            </Button>
            {post.customCoverUrl && (
              <Button variant="ghost" onClick={() => submit({ intent: "cover", url: "" })}>
                Use first image in the story
              </Button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={IMAGE_UPLOAD_ACCEPT}
            className="hidden"
            onChange={(e) => {
              void pickCover(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        <label className="flex flex-col gap-1.5">
          <span>Summary</span>
          <TextArea
            rows={4}
            value={summary}
            placeholder={post.derivedExcerpt || "Shown under the headline"}
            onChange={(e) => setSummary(e.target.value)}
            onBlur={saveSummary}
          />
        </label>
        <Toggle
          tone="os"
          label="Public"
          description={audienceNote}
          disabled={post.audienceLocked}
          checked={post.isPublic}
          onChange={(e) => submit({ intent: "visibility", public: e.target.checked ? "1" : "0" })}
        />
        {post.canPin && (
          <Toggle
            tone="os"
            label="Pin to top"
            description={post.status === "published" ? undefined : "Publish first"}
            disabled={post.status !== "published"}
            checked={post.pinned}
            onChange={(e) => submit({ intent: "pin", pinned: e.target.checked ? "1" : "0" })}
          />
        )}
      </div>
    </Drawer>
  );
}
