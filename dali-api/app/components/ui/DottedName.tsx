import { Fragment } from "react";

/** A machine name like `education.session.update`, which may wrap after each dot. */
export function DottedName({ name }: { name: string }) {
  return name.split(/(?<=\.)/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}
