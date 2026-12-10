import { SkeletonCard } from "@/components/scl/states";
export default function RecapsLoading() {
  return (
    <div
      aria-label="Loading recap studio"
      className="grid gap-6 md:grid-cols-2"
    >
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );
}
