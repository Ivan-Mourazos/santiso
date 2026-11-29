import type { ComponentPropsWithRef } from "react";
import styles from "./ScrollStrip.module.css";

export function ScrollStrip({ className = "", ...props }: ComponentPropsWithRef<"div">) {
  return <div {...props} className={styles.strip + " " + className} />;
}
