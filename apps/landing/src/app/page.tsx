import { Faq } from "@/components/home/faq";
import { Features } from "@/components/home/features";
import { FlowDemo } from "@/components/home/flow-demo";
import { GetSection } from "@/components/home/get-section";
import { Hero } from "@/components/home/hero";
import { ModelStrip } from "@/components/home/model-strip";
import { ReviewDemo } from "@/components/home/review-demo";
import { SystemDemo } from "@/components/home/system-demo";

export default function HomePage() {
  return (
    <div className="flex flex-col gap-12 pb-10 sm:gap-24 sm:pb-16">
      <Hero />
      <ModelStrip />
      <GetSection />
      <Features />
      <FlowDemo />
      <SystemDemo />
      <ReviewDemo />
      <Faq />
    </div>
  );
}
