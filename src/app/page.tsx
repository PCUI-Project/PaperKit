import { Layout } from "@/components/shell/Layout";
import { listDocuments, PaperListItem } from "@/app/actions/getDocument";

export const dynamic = "force-dynamic";

export default async function Home() {
  let papers: PaperListItem[] = [];
  try {
    papers = await listDocuments();
  } catch {
    // Empty library state until user adds preprocessed papers in data/papers/
  }

  return <Layout papers={papers} />;
}
