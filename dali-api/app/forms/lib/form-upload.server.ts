import { prisma } from "~/lib/db.server";
import { getUploadPost, isS3Configured } from "~/lib/s3.server";
import {
  FORM_UPLOAD_CAP,
  fileMatchesAccept,
  isBlockedUpload,
  isFormUploadKeyFor,
} from "~/lib/file-validation";
import { mintUploadKey, requestedFileName, splitRequestedKey } from "~/lib/upload-keys";
import type { Question } from "~/types";
import { formFillAccess } from "./public-form";
import { isFormOpen } from "./form-publish.server";

type Failure = { error: string; status: number };

export type FormUploadPost = { url: string; fields: Record<string, string>; key: string };

// Presigns one file answer for a form, found by its fill token. Anyone who may
// fill the form may upload to its file questions, signed in or not.
export async function presignFormUpload(args: {
  token: string;
  userId: string | null;
  key: string;
  contentType: string;
  contentLength?: number;
  request?: Request;
}): Promise<FormUploadPost | Failure> {
  const form = await prisma.form.findUnique({
    where: { publicToken: args.token },
    select: {
      id: true,
      published: true,
      closesAt: true,
      versions: { select: { questions: true } },
    },
  });
  if (!form || !isFormOpen(form)) return { error: "Form not found for this link.", status: 404 };

  const access = await formFillAccess(form, args.userId, args.request);
  if (access === "login") return { error: "Sign in to upload files to this form.", status: 401 };
  if (access !== "ok") return { error: "You don't have access to this form.", status: 403 };

  const requested = splitRequestedKey(args.key);
  const question = requested
    ? form.versions
        .flatMap((v) => (v.questions as unknown as Question[]) ?? [])
        .find((q) => q.type === "file" && isFormUploadKeyFor(args.key, q.key))
    : undefined;
  if (!requested || !question) return { error: "This question doesn't take files.", status: 400 };

  const fileName = requestedFileName(requested.name);
  if (isBlockedUpload(fileName, args.contentType)) {
    return { error: "File type not allowed", status: 400 };
  }
  const accept = question.data.accept;
  if (accept && !fileMatchesAccept(fileName, args.contentType, accept)) {
    return { error: `File type not allowed. Accepted: ${accept}`, status: 400 };
  }
  if (args.contentLength !== undefined && args.contentLength > FORM_UPLOAD_CAP.maxBytes) {
    return { error: `File too large (max ${FORM_UPLOAD_CAP.label})`, status: 413 };
  }
  if (!isS3Configured()) {
    return { error: "File storage is not configured on this server.", status: 503 };
  }

  const key = mintUploadKey(requested.dir, requested.name, args.userId);
  const { url, fields } = await getUploadPost(key, args.contentType, {
    maxBytes: FORM_UPLOAD_CAP.maxBytes,
    expiresIn: FORM_UPLOAD_CAP.expiresIn,
  });
  return { url, fields, key };
}
