// POST /api/upload/presign
// Body: { key: string, contentType: string, contentLength?: number, accept?: string }
// Returns: { url: string, fields: Record<string, string>, key: string }

import { requireAuth } from "~/lib/auth";
import { getUploadPost, isS3Configured } from '~/lib/s3.server'
import {
  fileMatchesAccept,
  isBlockedUpload,
  uploadCapForUploader,
} from '~/lib/file-validation'
import {
  isUploadKeyIssuedTo,
  mintUploadKey,
  requestedFileName,
  splitRequestedKey,
  uploadPurposeFor,
} from '~/lib/upload-keys'
import { isLabMember } from '~/lib/roles'
import { canUploadSubmissionFile } from '~/education/lib/submission-files.server'
import { checkRateLimit } from '~/lib/rate-limit'

// A full gallery batch is 10 photos × 3 uploads (original, display copy, tile).
const RATE_LIMIT_MAX = 30
const RATE_LIMIT_WINDOW_MS = 60_000

export async function action({ request }: { request: Request }) {
  try {
    const auth = await requireAuth(request)
    if (!auth.ok) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const rateLimited = checkRateLimit(
      request,
      { max: RATE_LIMIT_MAX, windowMs: RATE_LIMIT_WINDOW_MS },
      auth.user.sub,
    )
    if (rateLimited) return rateLimited

    const { key, contentType, contentLength, accept } = await request.json()

    if (!key || typeof key !== 'string') {
      return Response.json({ error: 'key is required' }, { status: 400 })
    }
    if (!contentType || typeof contentType !== 'string') {
      return Response.json({ error: 'contentType is required' }, { status: 400 })
    }
    if (accept !== undefined && typeof accept !== 'string') {
      return Response.json({ error: 'accept must be a string' }, { status: 400 })
    }

    const requested = splitRequestedKey(key)
    const purpose = requested ? uploadPurposeFor(requested.dir) : null
    if (!requested || !purpose) {
      return Response.json({ error: "Files can't be uploaded there" }, { status: 400 })
    }
    const userId = auth.user.sub
    let labMember: boolean | undefined
    const checkLabMember = async () => (labMember ??= await isLabMember(userId, request))
    if (purpose.audience === 'labMember' && !(await checkLabMember())) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (purpose.audience === 'enrolledStudent' && !(await canUploadSubmissionFile(userId, purpose.assignmentId!))) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (purpose.owner === 'dir' && purpose.ownerId !== userId) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }

    let scopedKey: string
    if (purpose.owner === 'derived') {
      // A small copy keeps the name of the image it belongs to, so only that image's uploader may store one.
      const base = `uploads/${purpose.baseDir}/${requested.name}`
      if (!isUploadKeyIssuedTo(base, userId, purpose.baseDir!)) {
        return Response.json({ error: "Files can't be uploaded there" }, { status: 400 })
      }
      scopedKey = `uploads/${requested.dir}/${requested.name}`
    } else {
      scopedKey = mintUploadKey(requested.dir, requested.name, purpose.owner === 'tag' ? userId : null)
    }
    const fileName = requestedFileName(requested.name)
    const cap = await uploadCapForUploader(scopedKey, checkLabMember)

    if (isBlockedUpload(fileName, contentType)) {
      return Response.json({ error: 'File type not allowed' }, { status: 400 })
    }
    if (purpose.accept && !fileMatchesAccept(fileName, contentType, purpose.accept)) {
      return Response.json({ error: 'File type not allowed' }, { status: 400 })
    }

    if (accept && !fileMatchesAccept(fileName, contentType, accept)) {
      return Response.json(
              { error: `File type not allowed. Accepted: ${accept}` },
              { status: 400 },
            )
    }
    // Cheap pre-check that returns a clean 413 before signing. The presigned
    // POST policy below also enforces the size cap server-side, so this is
    // only for UX — the client cannot bypass the real limit.
    if (contentLength !== undefined) {
      if (typeof contentLength !== 'number' || !Number.isFinite(contentLength) || contentLength < 0) {
        return Response.json({ error: 'contentLength must be a non-negative number' }, { status: 400 })
      }
      if (contentLength > cap.maxBytes) {
        return Response.json(
                  { error: `File too large (max ${cap.label})` },
                  { status: 413 },
                )
      }
    }

    // Say so plainly when the bucket isn't configured. Without this the AWS SDK
    // throws on a missing bucket and every caller — the editor's image
    // drag-drop, project banners, avatars, file uploads — reports the same
    // opaque "Failed to generate upload URL", which reads as a bug in the
    // feature rather than a missing local credential.
    if (!isS3Configured()) {
      return Response.json(
        { error: 'File storage is not configured on this server (AWS_S3_BUCKET / credentials).' },
        { status: 503 },
      )
    }

    const { url, fields } = await getUploadPost(scopedKey, contentType, {
      maxBytes: cap.maxBytes,
      expiresIn: cap.expiresIn,
    })
    return Response.json({ url, fields, key: scopedKey })
  } catch (err) {
    console.error('Upload presign error:', err)
    return Response.json(
      { error: 'Failed to generate upload URL' },
      { status: 500 },
    )
  }
}
