import type { Metadata } from "next";
import TcmWorkspace from "./tcm-workspace";

export const metadata: Metadata = {
  title: "岐智溯源 | DeepMed",
  description: "基于知识图谱与自适应证据推理的中医药可信智能检索平台",
};

export default function TcmPage() {
  return <TcmWorkspace />;
}
