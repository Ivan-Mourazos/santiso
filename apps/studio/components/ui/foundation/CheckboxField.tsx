import type { ComponentPropsWithRef, ReactNode } from "react";
import styles from "./Fields.module.css";

export function CheckboxField({
  children,
  ...input
}: Omit<ComponentPropsWithRef<"input">, "type" | "children"> & { children: ReactNode }) {
  return (
    <label className={styles.checkboxField}>
      <input {...input} type="checkbox" />
      {children}
    </label>
  );
}
