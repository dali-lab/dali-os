import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/components/doc/upload", () => ({ imageThumb: vi.fn() }));
vi.mock("~/lib/upload-client", () => ({ uploadFileToS3AtKey: vi.fn() }));

import { imageThumb } from "~/components/doc/upload";
import { uploadFileToS3AtKey } from "~/lib/upload-client";
import { uploadProjectCoverThumb } from "../project-cover-upload";

const image = new Blob(["x"], { type: "image/jpeg" });
const thumb = new File(["t"], "thumb.webp", { type: "image/webp" });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(imageThumb).mockResolvedValue(thumb);
  vi.mocked(uploadFileToS3AtKey).mockResolvedValue({} as never);
});

describe("uploadProjectCoverThumb", () => {
  it("uploads the small copy into the cover's thumbs folder", async () => {
    await uploadProjectCoverThumb("uploads/project-images/p1/c.jpg", image);
    expect(imageThumb).toHaveBeenCalledWith(image);
    expect(uploadFileToS3AtKey).toHaveBeenCalledWith(thumb, "uploads/project-images/p1/thumbs/c.jpg");
  });

  it("does nothing for a key that isn't a project cover", async () => {
    await uploadProjectCoverThumb("uploads/doc-images/c.jpg", image);
    expect(imageThumb).not.toHaveBeenCalled();
    expect(uploadFileToS3AtKey).not.toHaveBeenCalled();
  });

  it("uploads nothing when no copy could be made", async () => {
    vi.mocked(imageThumb).mockResolvedValue(null);
    await uploadProjectCoverThumb("uploads/project-images/p1/c.gif", image);
    expect(uploadFileToS3AtKey).not.toHaveBeenCalled();
  });

  it("never fails the cover upload when the copy fails", async () => {
    vi.mocked(uploadFileToS3AtKey).mockRejectedValue(new Error("network"));
    await expect(uploadProjectCoverThumb("uploads/project-images/p1/c.jpg", image)).resolves.toBeUndefined();
    vi.mocked(imageThumb).mockRejectedValue(new Error("decode"));
    await expect(uploadProjectCoverThumb("uploads/project-images/p1/c.jpg", image)).resolves.toBeUndefined();
  });
});
