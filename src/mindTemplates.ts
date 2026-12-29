// Ready-made mind maps to copy. Each follows a method from the people who wrote the books on mind maps:
// one main idea with a picture in the middle, 3 to 8 main branches in their own colours, one word on each line,
// a blank branch or two that asks to be filled in (Phil Chambers' tip), and a last branch of things to do,
// marked ✅, whose ideas can become tasks in the planner.
// Research: /mnt/project-files/taskeex/research/reports/Mind map templates to copy.md (project files).
import { addChild, newMind, root, tidy, update, type MindMap } from './mindmap'

/** A branch: its word, an optional sticker, and the words under it. An empty word is a blank branch to fill in. */
type B = [text: string, kids?: string[], icon?: string]

export type MindTemplate = {
  id: string
  name: string
  /** Where the shape comes from, shown small under the name. */
  from: string
  /** The question the map answers. */
  question: string
  group: 'Think' | 'Plan' | 'Learn' | 'Life'
  icon: string
  centre: string
  branches: B[]
}

/** Marks a branch of things to do: its ideas are ready to become planner tasks. */
const DO = '✅'

export const MIND_TEMPLATES: MindTemplate[] = [
  {
    id: 'brainstorm',
    name: 'Brainstorm anything',
    from: 'Tony Buzan · Phil Chambers',
    question: 'What am I thinking about?',
    group: 'Think',
    icon: '💡',
    centre: 'Idea',
    branches: [
      ['WHY', ['Goal', 'Problem']],
      ['IDEAS', ['', '', 'Wild']],
      ['QUESTIONS', ['Unknowns', 'Ask']],
      ['BEST', ['Top three']],
      ['NEXT', ['Step', 'When'], DO],
    ],
  },
  {
    id: 'decision',
    name: 'Make a decision',
    from: 'Options, pros and cons',
    question: 'Which way should I go?',
    group: 'Think',
    icon: '⚖️',
    centre: 'Decision',
    branches: [
      ['OPTION A', ['Pros', 'Cons']],
      ['OPTION B', ['Pros', 'Cons']],
      ['CRITERIA', ['Cost', 'Time', 'Joy']],
      ['UNKNOWNS', ['Research', 'Ask'], DO],
      ['GUT', ['Feeling']],
      ['CHOICE', ['Decision', 'First step'], DO],
    ],
  },
  {
    id: 'problem',
    name: 'Solve a problem',
    from: "Dan Roam's six W's · fishbone",
    question: 'What is going wrong, and why?',
    group: 'Think',
    icon: '🧩',
    centre: 'Problem',
    branches: [
      ['WHAT', ['Symptoms']],
      ['WHO', ['Affected']],
      ['WHEN', ['Pattern', 'Place']],
      ['WHY', ['People', 'Process', 'Tools', 'Surroundings']],
      ['FIXES', ['', '']],
      ['ACTIONS', ['Try', 'Owner', 'Date'], DO],
    ],
  },
  {
    id: 'swot',
    name: 'Weigh it up',
    from: 'SWOT',
    question: 'Where do I stand?',
    group: 'Think',
    icon: '🧭',
    centre: 'Plan',
    branches: [
      ['STRENGTHS', ['', '']],
      ['WEAKNESSES', ['', '']],
      ['OPPORTUNITIES', ['', '']],
      ['THREATS', ['', '']],
      ['ACTIONS', ['Use', 'Fix'], DO],
    ],
  },
  {
    id: 'week',
    name: 'Plan my week',
    from: "David Allen's weekly review",
    question: 'What matters this week?',
    group: 'Plan',
    icon: '📅',
    centre: 'Week',
    branches: [
      ['CLEAR', ['Inbox', 'Notes', 'Loose ends']],
      ['CURRENT', ['Calendar', 'Waiting', 'Projects']],
      ['CREATIVE', ['Someday', 'Ideas']],
      ['FOCUS', ['Work', 'Health', 'Family']],
      ['NEXT', ['Monday', 'Wednesday', 'Friday'], DO],
    ],
  },
  {
    id: 'project',
    name: 'Plan a project',
    from: 'Project plan',
    question: 'What does done look like?',
    group: 'Plan',
    icon: '🚀',
    centre: 'Project',
    branches: [
      ['GOAL', ['Outcome', 'Done when']],
      ['TASKS', ['Step one', 'Step two', ''], DO],
      ['DATES', ['Start', 'Milestone', 'Deadline'], DO],
      ['PEOPLE', ['Who', 'Help']],
      ['RESOURCES', ['Money', 'Tools']],
      ['RISKS', ['Risk', 'Fix']],
    ],
  },
  {
    id: 'trip',
    name: 'Plan a trip',
    from: "Tony Buzan's holiday map",
    question: 'Where are we going?',
    group: 'Plan',
    icon: '✈️',
    centre: 'Trip',
    branches: [
      ['TYPE', ['Beach', 'City', 'Adventure']],
      ['EQUIPMENT', ['Camera', 'Chargers']],
      ['CLOTHES', ['Day', 'Night', 'Weather']],
      ['SHUTDOWN', ['Plants', 'Post', 'Bills'], DO],
      ['BUDGET', ['Travel', 'Stay', 'Food']],
      ['BOOKING', ['Flights', 'Hotel', 'Tickets'], DO],
    ],
  },
  {
    id: 'party',
    name: 'Plan a party',
    from: 'Event plan',
    question: 'What are we celebrating?',
    group: 'Plan',
    icon: '🎉',
    centre: 'Party',
    branches: [
      ['GUESTS', ['Invite', 'Reply']],
      ['VENUE', ['Place', 'Music']],
      ['FOOD', ['Menu', 'Drinks', 'Cake']],
      ['SCHEDULE', ['Start', 'Games']],
      ['BUDGET', ['Limit']],
      ['TO DO', ['Shop', 'Decorate', 'Clean'], DO],
    ],
  },
  {
    id: 'study',
    name: 'Study notes',
    from: 'Cornell notes',
    question: 'What did I learn today?',
    group: 'Learn',
    icon: '🎓',
    centre: 'Topic',
    branches: [
      ['CUES', ['Keywords', 'Questions']],
      ['NOTES', ['Idea one', 'Idea two', '']],
      ['TERMS', ['Meaning']],
      ['SUMMARY', ['One line']],
      ['REVIEW', ['Tomorrow', 'Next week', 'Next month'], DO],
    ],
  },
  {
    id: 'book',
    name: 'Summarise a book',
    from: 'Book notes',
    question: 'What is this book telling me?',
    group: 'Learn',
    icon: '📚',
    centre: 'Book',
    branches: [
      ['BIG IDEA', ['One line']],
      ['CHAPTERS', ['', '', '']],
      ['QUOTES', ['Favourite']],
      ['STORIES', ['Examples']],
      ['APPLY', ['Habit', 'Try'], DO],
      ['RELATED', ['Books']],
    ],
  },
  {
    id: 'essay',
    name: 'Plan an essay',
    from: 'Essay or talk outline',
    question: 'What am I trying to say?',
    group: 'Learn',
    icon: '✍️',
    centre: 'Essay',
    branches: [
      ['THESIS', ['Claim']],
      ['ARGUMENTS', ['First', 'Second', 'Third']],
      ['COUNTER', ['Objection', 'Reply']],
      ['INTRO', ['Hook']],
      ['ENDING', ['Takeaway']],
      ['SOURCES', ['Read', 'Quote'], DO],
    ],
  },
  {
    id: 'life',
    name: 'Balance my life',
    from: 'Wheel of life',
    question: 'How happy am I with each part, from 1 to 10?',
    group: 'Life',
    icon: '☀️',
    centre: 'Me',
    branches: [
      ['HEALTH', ['Score', 'One better'], '💪'],
      ['WORK', ['Score', 'One better'], '💼'],
      ['MONEY', ['Score', 'One better'], '💰'],
      ['FAMILY', ['Score', 'One better'], '🏠'],
      ['LOVE', ['Score', 'One better'], '❤️'],
      ['FUN', ['Score', 'One better'], '🎈'],
      ['GROWTH', ['Score', 'One better'], '🌱'],
      ['ACTIONS', ['', ''], DO],
    ],
  },
  {
    id: 'goal',
    name: 'Reach a goal',
    from: 'GROW coaching',
    question: 'What do I want, and what will I do?',
    group: 'Life',
    icon: '🎯',
    centre: 'Goal',
    branches: [
      ['GOAL', ['Success', 'Deadline']],
      ['REALITY', ['Now', 'Tried', 'Blocks']],
      ['OPTIONS', ['', '', 'Advice']],
      ['WILL', ['Actions', 'When', 'Who'], DO],
    ],
  },
  {
    id: 'setback',
    name: 'Learn from a setback',
    from: "Tony Buzan's TEFCAS",
    question: 'What happened, and what will I change?',
    group: 'Life',
    icon: '🔁',
    centre: 'Setback',
    branches: [
      ['TRIAL', ['Attempt']],
      ['EVENT', ['Result']],
      ['FEEDBACK', ['Signs', 'Others']],
      ['CHECK', ['Why']],
      ['ADJUST', ['Change', 'Next try'], DO],
      ['SUCCESS', ['Looks like']],
    ],
  },
]

export const GROUPS: MindTemplate['group'][] = ['Think', 'Plan', 'Learn', 'Life']

/** A fresh copy of a template as a mind map of its own, laid out neatly. */
export function mindFromTemplate(t: MindTemplate): MindMap {
  let m: MindMap = newMind(t.centre)
  m = update(m, root(m).id, { icon: t.icon })
  const r = root(m).id
  for (const [text, kids = [], icon] of t.branches) {
    const b = addChild(m, r)
    m = update(b.map, b.id, { text, icon })
    for (const k of kids) {
      const c = addChild(m, b.id)
      m = update(c.map, c.id, { text: k })
    }
  }
  return tidy(m)
}
