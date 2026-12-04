import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const inputType = (types) => `JSXOpeningElement[name.name="input"] > JSXAttribute[name.name="type"][value.value=/^(${types})$/]`;
const windowCall = (fn) => `CallExpression[callee.type="MemberExpression"][callee.object.name="window"][callee.property.name="${fn}"]`;

export const nativeControlSelectors = [
  { selector: 'JSXOpeningElement[name.name="select"]', message: 'Use Select from "~/components/ui/floating" instead of a native <select>.' },
  { selector: inputType("checkbox"), message: 'Use Checkbox from "~/components/ui/Checkbox" instead of <input type="checkbox">.' },
  { selector: inputType("radio"), message: 'Use Radio from "~/components/ui/Radio" instead of <input type="radio">.' },
  { selector: inputType("date|datetime-local|month|week"), message: 'Use DateField from "~/components/ui/DateField" instead of a native date input.' },
  { selector: inputType("time"), message: 'Use TimeField from "~/components/ui/TimeField" instead of <input type="time">.' },
  ...["confirm", "alert", "prompt"].map((fn) => ({ selector: windowCall(fn), message: `Use useDialog() from "~/components/ui/dialog" instead of window.${fn}().` })),
];

export default [
  { ignores: ["app/generated/**"] },
  {
    files: ["app/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "react-hooks": reactHooks, "@typescript-eslint": tseslint.plugin },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["app/**/*.tsx"],
    ignores: ["app/components/ui/**", "**/*.test.tsx", "**/__tests__/**"],
    rules: { "no-restricted-syntax": ["error", ...nativeControlSelectors] },
  },
];
