import { KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

type Activator = (typeof PointerSensor.activators)[number];
const pointerDown = PointerSensor.activators[0].handler;

export class NonTouchPointerSensor extends PointerSensor {
  static activators: Activator[] = [
    {
      eventName: "onPointerDown",
      handler: (event, options) => (event.nativeEvent as PointerEvent).pointerType !== "touch" && pointerDown(event, options),
    },
  ];
}

export const TOUCH_DRAG = { delay: 200, tolerance: 8 };

export function useSlideSortSensors(distance: number) {
  return useSensors(
    useSensor(NonTouchPointerSensor, { activationConstraint: { distance } }),
    useSensor(TouchSensor, { activationConstraint: TOUCH_DRAG }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}
