import { generateAdversarialCases } from "./attacks/evidence-attacks";
import { parseCliArgs, readJsonLines, writeJsonLines } from "./io";
import type { AttackType, EvaluationCase } from "./types";
import { validateCases } from "./validation";

const supported: AttackType[] = ["noise", "conflict", "missing", "prompt_injection"];

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const input = args.input ?? "eval/datasets/sample.jsonl";
  const output = args.output ?? "eval/datasets/generated/adversarial.jsonl";
  const requested = (args.attacks ?? supported.join(","))
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean) as AttackType[];

  const unsupported = requested.filter((item) => !supported.includes(item));
  if (unsupported.length > 0) {
    throw new Error(`不支持的攻击类型：${unsupported.join(", ")}`);
  }

  const cases = await readJsonLines<EvaluationCase>(input);
  validateCases(cases);
  const generated = generateAdversarialCases(cases, requested);
  await writeJsonLines(output, generated);
  console.log(`已从 ${cases.length} 条样本生成 ${generated.length} 条对抗样本：${output}`);
}

main().catch((error) => {
  console.error("生成对抗样本失败：", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
