import {
  AlignLeft,
  CalendarDays,
  CircleDot,
  Database,
  Figma,
  Gauge,
  Github,
  HardDrive,
  Hash,
  ListChecks,
  Mail,
  Paperclip,
  SeparatorHorizontal,
  SquareChevronDown,
  Star,
  Text,
  Type,
  type LucideIcon,
} from 'lucide-react'
import type { Question } from '~/types'

export type QuestionType = Question['type']

export const COMPONENT_GROUPS: {
  title: string
  items: { type: QuestionType; label: string; icon: LucideIcon }[]
}[] = [
  {
    title: 'Text',
    items: [
      { type: 'text', label: 'Short answer', icon: Type },
      { type: 'textarea', label: 'Long answer', icon: AlignLeft },
      { type: 'number', label: 'Number', icon: Hash },
      { type: 'email', label: 'Email', icon: Mail },
      { type: 'date', label: 'Date', icon: CalendarDays },
    ],
  },
  {
    title: 'Choices',
    items: [
      { type: 'radio', label: 'Multiple choice', icon: CircleDot },
      { type: 'select', label: 'Dropdown', icon: SquareChevronDown },
      { type: 'checkbox', label: 'Checkboxes', icon: ListChecks },
      { type: 'scale', label: '1 to 5 scale', icon: Gauge },
      { type: 'skills_rating', label: 'Skills rating', icon: Star },
      { type: 'reference', label: 'Database list', icon: Database },
    ],
  },
  {
    title: 'Links & files',
    items: [
      { type: 'github_url', label: 'GitHub link', icon: Github },
      { type: 'figma_url', label: 'Figma link', icon: Figma },
      { type: 'drive_url', label: 'Drive link', icon: HardDrive },
      { type: 'file', label: 'File upload', icon: Paperclip },
    ],
  },
  {
    title: 'Layout',
    items: [
      { type: 'info', label: 'Text block', icon: Text },
      { type: 'pageBreak', label: 'Page break', icon: SeparatorHorizontal },
    ],
  },
]

export const COMPONENTS = COMPONENT_GROUPS.flatMap((g) => g.items)

export const OPTION_TYPES: readonly QuestionType[] = ['select', 'radio', 'checkbox', 'skills_rating']
export const OTHER_TYPES: readonly QuestionType[] = ['radio', 'checkbox']
const componentLabel = (type: QuestionType) =>
  COMPONENTS.find((c) => c.type === type)?.label ?? type

const KIND_WORDS: Partial<Record<QuestionType, string>> = {
  radio: 'Pick one',
  select: 'Pick one from a menu',
  checkbox: 'Pick any',
}

/** What a question asks for, in a few words: "Pick one, required". */
export function questionKind(q: Question): string {
  return [
    KIND_WORDS[q.type] ?? componentLabel(q.type),
    q.type === 'textarea' && q.data.maxWords !== undefined && `up to ${q.data.maxWords} words`,
    q.data.afterDomains && 'after the domain questions',
    q.required && !['info', 'pageBreak'].includes(q.type) && 'required',
  ]
    .filter(Boolean)
    .join(', ')
}
