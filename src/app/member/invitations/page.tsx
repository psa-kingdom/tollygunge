import { redirect } from "next/navigation";
import { currentActor } from "@/lib/actor";
import { AccountShell } from "@/components/site-shell";
import { PersonalEventInvitations } from "@/components/personal-event-invitations";
export const dynamic="force-dynamic";
export const metadata={title:"Your event invitations",robots:{index:false,follow:false}};
export default async function Page(){if(!await currentActor())redirect("/login");return <AccountShell><main id="main" className="page-content"><PersonalEventInvitations full/></main></AccountShell>;}
