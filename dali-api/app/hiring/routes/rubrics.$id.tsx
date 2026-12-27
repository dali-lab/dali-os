import { LISTS } from "~/lib/page-trails";
import { redirect, useLoaderData } from 'react-router'
import type { Route } from './+types/rubrics.$id'
import { prisma } from '~/lib/db.server'
import { HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";
import { requireCoreOrDomainLead } from "~/lib/auth";
import { createRubricVersion, renameRubric } from '~/hiring/lib/rubrics.server'
import { redirectToLogin } from '~/lib/login-next'
import { getCollabToken } from "~/lib/collab-token.server";
import { RubricDetail } from '~/hiring/components/RubricDetail'

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringLibrary,
    { label: (data as { rubric?: { name?: string } }).rubric?.name || "Rubric" },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const name = (data as any)?.rubric?.name
  return [{ title: `${name || 'Rubric'} · DALI OS` }]
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const gate = await requireCoreOrDomainLead(request)
  if (!gate.ok) return gate.response

  const rubric = await prisma.rubric.findUnique({
    where: { id: params.id },
    include: {
      versions: {
        include: { createdBy: { select: HIRING_STAFF_USER_SELECT } },
        orderBy: { versionNumber: 'asc' },
      },
    },
  })
  if (!rubric) throw new Response('Not found', { status: 404 })

  // Session token passed to useSharedArray for the rubric:{id}:draft collab room.
  const collabToken = await getCollabToken(request)

  return { rubric, collabToken }
}

export async function action({ request, params }: Route.ActionArgs) {
  const gate = await requireCoreOrDomainLead(request)
  if (!gate.ok) return gate.response
  const auth = gate.auth

  const user = await prisma.user.findUnique({ where: { id: auth.user.sub }, select: { id: true } })
  if (!user) return redirectToLogin(request)

  const formData = await request.formData()
  const intent = formData.get('intent') as string

  if (intent === 'create-version') {
    const criteriaJson = formData.get('criteria') as string
    const criteria = JSON.parse(criteriaJson || '[]')

    await createRubricVersion({ rubricId: params.id, criteria, actorId: user.id, request })

    return redirect(`/hiring/rubrics/${params.id}`)
  }

  if (intent === 'rename') {
    const name = String(formData.get('name') ?? '').trim()
    if (!name) return Response.json({ error: 'Enter a name' }, { status: 400 })
    if (!(await renameRubric({ rubricId: params.id, name, actorId: user.id, request }))) {
      throw new Response('Not found', { status: 404 })
    }
  }

  return null
}

export default function RubricPage() {
  const { rubric } = useLoaderData<typeof loader>()
  return <RubricDetail key={rubric.id} />
}
