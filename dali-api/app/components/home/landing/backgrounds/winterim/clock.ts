import { bakerScene } from '~/components/home/baker/scene'

export type ClockAngles = { hour: number; minute: number }

/** Baker's hands at `date`, in Hanover time whatever the viewer's zone, in degrees clockwise from 12. */
export function globeClockAngles(date: Date): ClockAngles {
  const { hour, minute } = bakerScene(date)
  return { hour: (hour % 12) * 30 + minute / 2, minute: minute * 6 }
}
