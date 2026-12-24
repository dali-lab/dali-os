import { forwardRef, type InputHTMLAttributes, type ChangeEvent, type ReactNode } from "react";
import { Search } from "lucide-react";
import { cn } from "~/lib/cn";
import { fieldClass, fieldTriggerClass } from "./field-styles";

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  // Optional so the same pill also works uncontrolled — a GET filter form can
  // pass `name`/`defaultValue` and let the browser own the value.
  value?: string;
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  containerClassName?: string;
  /** "lg" is for the command palette; every other search is one height. */
  size?: "sm" | "lg";
  /** "bare" drops the card surface, border and ring, for a search that sits
   *  inside another surface (command palette, pickers). */
  variant?: "field" | "bare";
  /** Sits at the start of the field in place of the search glyph (a chip for
   *  the scope the search runs inside). */
  leading?: ReactNode;
}

const BARE = "w-full bg-transparent text-foreground placeholder:text-os-muted focus:outline-none";

const SIZES = {
  lg: { input: "h-12 pl-12 pr-4 text-base", icon: "left-4 w-5 h-5" },
  sm: { input: "pl-8 pr-2.5", icon: "left-2.5 w-3.5 h-3.5" },
} as const;

/** The one search field: 32px in a toolbar. The ref reaches the input. */
export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    { value, onChange, placeholder, className, containerClassName, size = "sm", variant = "field", leading, ...props },
    ref,
  ) {
    const s = SIZES[size];
    if (leading) {
      return (
        <div
          className={cn(
            variant === "bare" ? "w-full text-foreground" : fieldTriggerClass("sm"),
            "flex items-center gap-1.5 pl-1.5 pr-3",
            size === "lg" ? "h-12" : variant === "bare" && "h-8",
            containerClassName,
          )}
        >
          {leading}
          <input
            ref={ref}
            type="search"
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            className={cn("h-full min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none", className)}
            {...props}
          />
        </div>
      );
    }
    return (
      <div className={cn("relative", containerClassName)}>
        <Search
          className={cn(
            "absolute top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none",
            s.icon,
          )}
        />
        <input
          ref={ref}
          type="search"
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          className={cn(variant === "bare" ? cn(BARE, size !== "lg" && "h-8 text-[13px]") : fieldClass({ variant: "field", size: "sm" }), s.input, className)}
          {...props}
        />
      </div>
    );
  },
);
