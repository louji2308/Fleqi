import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest runs with globals disabled, so Testing Library cannot register its
// own cleanup. Unmount every render after each test explicitly.
afterEach(() => cleanup());
