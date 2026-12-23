import { requireCapperAccess } from "@/lib/session";
import { getRecapData } from "@/lib/queries/recaps";
import { RecapStudio } from "@/components/scl/recap-studio";

export const metadata = { title: "Social media recaps" };
export default async function RecapsPage() {
  const user = await requireCapperAccess();
  return <RecapStudio data={await getRecapData(user.id)} />;
}
