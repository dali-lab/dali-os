import { Pill } from "~/components/ui/Pill";
import { Spinner } from "~/components/ui/Spinner";
import { quoted } from "~/lib/confirm-copy";
import { type CSSProperties, type ReactNode, useId, useState } from 'react'
import { Button } from "~/components/ui/Button";
import { Form, useLoaderData } from 'react-router'
import {
  Plus,
  Trash2,
  GripVertical,
  Pencil,
  Undo2,
  Redo2,
} from 'lucide-react'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useDialog } from "~/components/ui/dialog";
import type { loader } from '~/hiring/routes/rubrics.$id'
import type { RubricCriterion } from '~/types'
import { formatDateTime, fullName } from '~/lib/display'
import { useUserTimeZone } from '~/hooks/useUserTimeZone'
import { useSharedArray } from '~/components/collab/useSharedCollection'
import { useUndoKeys } from '~/hooks/useUndoKeys'
import { rubricDraftName } from '~/collab/roomName'
import { TextInput } from "~/components/ui/TextInput"
import {
  ManagedEditorShell,
  RestoreVersionButton,
} from '~/components/editor/ManagedEditorShell'
import { VersionList, nextVersionNumber } from '~/hiring/components/VersionList'
import { SectionHeading } from '~/components/SectionHeading'
import { EmptyState } from '~/components/ui/empty-state/EmptyState'
import { IconButton } from "~/components/ui/IconButton";

// ─── SortableCriterionRow ────────────────────────────────────────────────────

// Mirrors SortableQuestionRow in FormBuilder: owns the dnd-kit node ref +
// transform, hands drag-handle props to the grip via a render prop.
function SortableCriterionRow({
  id,
  disabled,
  children,
}: {
  id: string
  disabled: boolean
  children: (dragHandleProps: Record<string, unknown>, isDragging: boolean) => ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition }
  const dragHandleProps = disabled ? {} : ({ ...attributes, ...listeners } as Record<string, unknown>)
  return (
    <div ref={setNodeRef} style={style}>
      {children(dragHandleProps, isDragging)}
    </div>
  )
}

const LOADING_DRAFT = "Loading the draft"

const criteriaCount = (n: number) => `${n} ${n === 1 ? "criterion" : "criteria"}`;

export function RubricDetail() {
  const { rubric, collabToken } = useLoaderData<typeof loader>()
  const tz = useUserTimeZone()

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(
    rubric.versions.length ? rubric.versions[rubric.versions.length - 1].id : null,
  )
  const [isCreatingVersion, setIsCreatingVersion] = useState(false)

  const [newLabel, setNewLabel] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newMaxScore, setNewMaxScore] = useState(5)

  const [editingKey, setEditingKey] = useState<string | null>(null)
  const dialog = useDialog()
  const [editLabel, setEditLabel] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editMaxScore, setEditMaxScore] = useState(5)

  const [activeId, setActiveId] = useState<string | null>(null)
  const dndId = useId()
  const dragSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const selectedVersion = rubric.versions.find((v) => v.id === selectedVersionId) ?? rubric.versions.at(-1)

  // Bootstrap the collab room from the selected version's criteria so a new
  // room opens with the current saved snapshot (mirrors FormBuilder's pattern).
  const initialCriteria = selectedVersion
    ? (selectedVersion.criteria as unknown as RubricCriterion[])
    : []

  // Collab substrate: backed by a Hocuspocus Y.Array room when collabToken is
  // provided. Always called (stable hook call count); only active when drafting.
  // We pass collabToken only while isCreatingVersion so the room activates on
  // "New version" and disconnects when the user cancels / saves.
  const collabActive = isCreatingVersion && !!collabToken
  const roomName = rubricDraftName(rubric.id)
  const {
    items: criteria,
    push: collabPush,
    remove: collabRemove,
    move: collabMove,
    setItems: collabSetItems,
    replace: collabReplace,
    synced,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useSharedArray<RubricCriterion>(
    roomName,
    collabActive ? collabToken : null,
    'items',
    initialCriteria,
    'key',
  )
  const ready = !collabActive || synced
  useUndoKeys({ undo, redo, canUndo, canRedo })

  const handleStartCreate = () => setIsCreatingVersion(true)

  const handleAddCriterion = () => {
    if (!ready || !newLabel.trim()) return
    const item: RubricCriterion = {
      key: `crit-${Date.now()}`,
      label: newLabel.trim(),
      description: newDescription.trim() || undefined,
      maxScore: newMaxScore,
    }
    collabPush(item)
    setNewLabel('')
    setNewDescription('')
    setNewMaxScore(5)
  }

  // The criteria list is a shared Y.Array, so a removal lands on every other
  // editor the moment it happens — hence the confirm, even mid-draft.
  const handleRemoveCriterion = async (key: string) => {
    const idx = criteria.findIndex((c) => c.key === key)
    if (idx === -1) return
    const ok = await dialog.confirm({
      title: `Remove ${quoted(criteria[idx].label, "this criterion")}?`,
      description:
        'It disappears for everyone editing this rubric. Scores already given against it in past reviews are kept.',
      confirmLabel: 'Remove',
      tone: 'destructive',
    })
    if (!ok) return
    collabRemove(idx)
    if (editingKey === key) setEditingKey(null)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const from = criteria.findIndex((c) => c.key === active.id)
    const to = criteria.findIndex((c) => c.key === over.id)
    if (from === -1 || to === -1) return
    // Commits to Y.Array (undo-able); observer propagates back as `items`.
    collabMove(from, to)
  }

  const startEditing = (c: RubricCriterion) => {
    setEditingKey(c.key)
    setEditLabel(c.label)
    setEditDescription(c.description ?? '')
    setEditMaxScore(c.maxScore)
  }

  const withEdit = (c: RubricCriterion): RubricCriterion =>
    c.key === editingKey
      ? { ...c, label: editLabel.trim() || c.label, description: editDescription.trim() || undefined, maxScore: editMaxScore }
      : c

  const commitEdit = () => {
    const idx = criteria.findIndex((c) => c.key === editingKey)
    if (idx !== -1) collabReplace(idx, withEdit(criteria[idx]))
    setEditingKey(null)
  }

  const handleRestoreVersion = (versionCriteria: RubricCriterion[]) => {
    collabSetItems(versionCriteria)
    setIsCreatingVersion(true)
  }

  const stopDrafting = () => {
    setIsCreatingVersion(false)
    setEditingKey(null)
  }

  const versionSidebar = (
    <VersionList
      versions={rubric.versions}
      selectedId={selectedVersion?.id ?? null}
      drafting={isCreatingVersion}
      onSelect={(id) => {
        setSelectedVersionId(id)
        stopDrafting()
      }}
      draftAction={(version) =>
        ready && (
          <RestoreVersionButton onRestore={() => handleRestoreVersion(version.criteria as unknown as RubricCriterion[])} />
        )
      }
    />
  )

  return (
    <ManagedEditorShell
      name={rubric.name}
      rename={{ name: rubric.name, renameIntent: 'rename' }}
      isDrafting={isCreatingVersion}
      primaryAction={
        !isCreatingVersion && rubric.versions.length > 0 && (
          <Button onClick={handleStartCreate}>
            <Plus className="size-icon" />
            New version
          </Button>
        )
      }
      versionSidebar={versionSidebar}
    >
      {isCreatingVersion ? (
        <div className="bg-card rounded-xl border border-border overflow-hidden flex flex-col min-h-[500px]">
          <div className="p-4 border-b border-border flex justify-between items-center flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-foreground">Version {nextVersionNumber(rubric.versions)}</h2>
              {collabToken && (
                <div className="flex items-center gap-1">
                  <IconButton label="Undo" tooltip="Undo (⌘Z)" icon={Undo2} onClick={undo} disabled={!canUndo} />
                  <IconButton label="Redo" tooltip="Redo (⌘⇧Z)" icon={Redo2} onClick={redo} disabled={!canRedo} />
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={stopDrafting}>
                Cancel
              </Button>
              <Form
                method="post"
                onSubmit={() => {
                  commitEdit()
                  stopDrafting()
                  setSelectedVersionId(null)
                }}
              >
                <input type="hidden" name="intent" value="create-version" />
                <input type="hidden" name="criteria" value={JSON.stringify(criteria.map(withEdit))} />
                <Button type="submit" disabledReason={!ready && LOADING_DRAFT}>
                  Save version
                </Button>
              </Form>
            </div>
          </div>

          <div className="p-6 flex-1 bg-muted/50">
            <div className="max-w-2xl mx-auto space-y-3">
              <DndContext
                id={dndId}
                sensors={dragSensors}
                collisionDetection={closestCenter}
                onDragStart={(e) => setActiveId(String(e.active.id))}
                onDragEnd={handleDragEnd}
                onDragCancel={() => setActiveId(null)}
              >
                <SortableContext
                  items={criteria.map((c) => c.key)}
                  strategy={verticalListSortingStrategy}
                >
                  {criteria.map((c) => (
                    <SortableCriterionRow
                      key={c.key}
                      id={c.key}
                      disabled={!ready || editingKey === c.key}
                    >
                      {(dragHandleProps, isDragging) =>
                        editingKey === c.key ? (
                          <div className="rounded-lg bg-os-well p-4 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                              <div className="col-span-3">
                                <label className="block text-xs font-medium text-foreground/70 mb-1">Label</label>
                                <TextInput
                                  size="sm"
                                  type="text"
                                  value={editLabel}
                                  onChange={(e) => setEditLabel(e.target.value)}
                                  autoFocus
                                />
                              </div>
                              <div className="col-span-1">
                                <label className="block text-xs font-medium text-foreground/70 mb-1">Max score</label>
                                <TextInput
                                  size="sm"
                                  type="number"
                                  min="1"
                                  max="100"
                                  value={editMaxScore}
                                  onChange={(e) => setEditMaxScore(parseInt(e.target.value) || 1)}
                                />
                              </div>
                            </div>
                            <TextInput
                              size="sm"
                              type="text"
                              placeholder="Description (optional)"
                              value={editDescription}
                              onChange={(e) => setEditDescription(e.target.value)}
                            />
                            <div className="flex justify-between">
                              <IconButton
                                label="Remove criterion"
                                icon={Trash2}
                                tone="destructive"
                                onClick={() => void handleRemoveCriterion(c.key)}
                              />
                              <Button variant="secondary" onClick={commitEdit}>
                                Done
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div
                            className={`bg-card border border-border rounded-lg p-4 flex gap-3 group transition-opacity ${isDragging ? 'opacity-40' : ''} ${activeId ? 'border-border' : ''}`}
                          >
                            {ready && (
                              <div
                                {...dragHandleProps}
                                aria-label={`Reorder ${c.label}`}
                                className="mt-1 cursor-grab active:cursor-grabbing text-os-muted hover:text-muted-foreground select-none touch-none dnd-touch-handle"
                              >
                                <GripVertical className="size-icon-lg" />
                              </div>
                            )}
                            <div className="flex-1">
                              <div className="flex justify-between items-start">
                                <h3 className="text-sm font-semibold text-foreground">{c.label}</h3>
                                <Pill>Max {c.maxScore}</Pill>
                              </div>
                              {c.description && (
                                <p className="text-sm text-muted-foreground mt-1">{c.description}</p>
                              )}
                            </div>
                            {ready && (
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 touch:opacity-100 focus-within:opacity-100 transition-opacity">
                                <IconButton label="Edit criterion" icon={Pencil} onClick={() => startEditing(c)} />
                                <IconButton
                                  label="Remove criterion"
                                  icon={Trash2}
                                  tone="destructive"
                                  onClick={() => void handleRemoveCriterion(c.key)}
                                />
                              </div>
                            )}
                          </div>
                        )
                      }
                    </SortableCriterionRow>
                  ))}
                </SortableContext>
              </DndContext>

              {criteria.length === 0 && (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {ready ? 'No criteria yet. Add the first one below.' : <Spinner label={LOADING_DRAFT} />}
                </div>
              )}

              <div className="bg-card border border-border rounded-lg p-4">
                <h4 className="text-sm font-semibold text-foreground mb-3">New criterion</h4>
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-3">
                    <div className="col-span-3">
                      <TextInput
                        size="sm"
                        type="text"
                        placeholder="Label (e.g. Communication)"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                      />
                    </div>
                    <div className="col-span-1">
                      <TextInput
                        size="sm"
                        type="number"
                        min="1"
                        max="100"
                        placeholder="Max score"
                        value={newMaxScore}
                        onChange={(e) => setNewMaxScore(parseInt(e.target.value) || 5)}
                      />
                    </div>
                  </div>
                  <TextInput
                    size="sm"
                    type="text"
                    placeholder="Description (optional)"
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddCriterion()}
                  />
                  <Button
                    variant="secondary"
                    onClick={handleAddCriterion}
                    disabledReason={ready ? !newLabel.trim() && "Give the criterion a label first." : LOADING_DRAFT}
                    className="w-full"
                  >
                    Add criterion
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : selectedVersion ? (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="p-6 border-b border-border">
            <SectionHeading title={`Version ${selectedVersion.versionNumber}`} hint={criteriaCount((selectedVersion.criteria as unknown as RubricCriterion[]).length)} />
            <p className="text-sm text-muted-foreground">
              Saved {formatDateTime(selectedVersion.createdAt, tz)} by {fullName(selectedVersion.createdBy)}
            </p>
          </div>
          <div className="p-6 bg-muted/50">
            <div className="max-w-2xl mx-auto space-y-4">
              {(selectedVersion.criteria as unknown as RubricCriterion[]).map((c) => (
                <div key={c.key} className="bg-card border border-border rounded-lg p-4">
                  <div className="flex justify-between items-start">
                    <h3 className="text-sm font-semibold text-foreground">{c.label}</h3>
                    <Pill>Max {c.maxScore}</Pill>
                  </div>
                  {c.description && (
                    <p className="text-sm text-muted-foreground mt-1">{c.description}</p>
                  )}
                </div>
              ))}
              {(selectedVersion.criteria as unknown as RubricCriterion[]).length === 0 && (
                <div className="text-center py-8">
                  <p className="text-muted-foreground">No criteria in this version.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <EmptyState
          art="graded-sheet"
          title="No versions yet"
          actions={
            <Button onClick={handleStartCreate}>
              <Plus className="size-icon" />
              New version
            </Button>
          }
        >
          Reviewers score applicants on the criteria in a saved version.
        </EmptyState>
      )}
    </ManagedEditorShell>
  )
}
