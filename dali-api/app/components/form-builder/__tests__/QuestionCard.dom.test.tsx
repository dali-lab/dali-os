// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { QuestionCard } from '~/components/form-builder/QuestionCard'
import { questionKind } from '~/components/form-builder/question-types'
import { click, renderDom } from '~/test-utils/render'
import type { Question } from '~/types'

vi.mock('~/components/form-builder/info-body', () => ({ InfoBody: () => null }))

const q = (over: Omit<Partial<Question>, 'data'> & { data?: Partial<Question['data']> } = {}): Question =>
  ({ key: 'q1', type: 'radio', required: true, ...over, data: { label: 'Working in 26S?', options: ['Yes', 'No'], ...over.data } }) as Question

const card = (question: Question, over = {}) => {
  const onEdit = vi.fn()
  const onRemove = vi.fn()
  const { container } = renderDom(<QuestionCard question={question} number={1} onEdit={onEdit} onRemove={onRemove} {...over} />)
  return { container, onEdit, onRemove }
}

describe('questionKind', () => {
  it('says what is asked for in a few words', () => {
    expect(questionKind(q())).toBe('Pick one, required')
    expect(questionKind(q({ type: 'checkbox', required: false }))).toBe('Pick any')
    expect(questionKind(q({ type: 'textarea', data: { maxWords: 200 } }))).toBe('Long answer, up to 200 words, required')
    expect(questionKind(q({ type: 'pageBreak' }))).toBe('Page break')
  })
})

describe('QuestionCard', () => {
  it('shows the number, the question and its choices, with Other when it is allowed', () => {
    const { container } = card(q({ data: { allowOther: true } }))
    expect(container.querySelector('h4')!.textContent).toBe('Working in 26S?')
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Yes', 'No', 'Other'])
    expect(container.textContent).toContain('Pick one, required')
  })

  it('says when it shows, what is wrong and its limits', () => {
    const { container } = card(q({ type: 'number', data: { options: undefined, min: 1, max: 9 } }), { showIf: '1 is Yes', problem: 'Question 1 is gone' })
    expect(container.textContent).toContain('Shown when 1 is Yes')
    expect(container.textContent).toContain('Question 1 is gone')
    expect(container.textContent).toContain('Min 1, Max 9')
  })

  it('opens from the question once, and removes from the menu without opening', () => {
    const { container, onEdit, onRemove } = card(q())
    click(container.querySelector('h4 button')!)
    expect(onEdit).toHaveBeenCalledTimes(1)
    click(container.querySelector("[aria-label='Actions for Working in 26S?']")!)
    click([...document.body.querySelectorAll("[role='menuitem']")].find((r) => r.textContent === 'Remove')!)
    expect(onRemove).toHaveBeenCalledTimes(1)
    expect(onEdit).toHaveBeenCalledTimes(1)
  })
})
