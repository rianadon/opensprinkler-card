import { nodeResolve } from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";
import typescript from "@rollup/plugin-typescript";
import terser from "@rollup/plugin-terser";
import json from "@rollup/plugin-json";

const plugins = [
  nodeResolve(),
  commonjs(),
  typescript({ outDir: "dist" }),
  json(),
  terser(),
];

export default [
  {
    input: "src/opensprinkler-card.ts",
    output: {
      dir: "dist",
      format: "es",
      inlineDynamicImports: true,
    },
    plugins: [...plugins],
    onwarn(warning, warn) {
      // @formatjs/intl-utils' compiled helpers test `this` at the top level, which is undefined in ES modules anyway
      if (warning.code === "THIS_IS_UNDEFINED" && warning.id?.includes("@formatjs/intl-utils")) return;
      warn(warning);
    },
  },
];
