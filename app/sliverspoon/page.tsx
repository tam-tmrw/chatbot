import { cookies } from "next/headers";
import { DemoGate } from "@/app/components/DemoGate";
import { SliverSpoonChat } from "@/app/sliverspoon/SliverSpoonChat";
import { cookieName } from "@/lib/demo-access";

export const dynamic = "force-dynamic";

export default async function SliverSpoonPage() {
  const jar = await cookies();
  if (jar.get(cookieName("sliverspoon"))?.value !== "1") {
    return (
      <main>
        <DemoGate demo="sliverspoon" />
      </main>
    );
  }
  return (
    <main>
      <SliverSpoonChat />
    </main>
  );
}