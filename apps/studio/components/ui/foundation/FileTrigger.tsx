import type { ComponentPropsWithRef, ReactNode } from "react";
import styles from "./Fields.module.css";

export function FileTrigger({
  children,
  ...input
}: Omit<ComponentPropsWithRef<"input">, "type" | "children"> & { children: ReactNode }) {
  return (
    <label className={styles.fileTrigger} data-file-trigger>
      {children}
      <input {...input} type="file" />
    </label>
  );
}
