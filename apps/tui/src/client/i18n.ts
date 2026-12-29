/** The shared wording throws until GT is set up. English is its source text, so nothing loads. */
import { initializeGT } from "gt-i18n";

// Takes effect before the promise returns; that only waits for other languages.
void initializeGT({ defaultLocale: "en" });
