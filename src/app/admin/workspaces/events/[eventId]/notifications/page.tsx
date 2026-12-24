import { notFound,redirect } from "next/navigation";
import { currentActor } from "@/lib/actor";
import { hasPermission } from "@/domain/access";
import { getDatabase } from "@/lib/database";
import { EventNotificationCentre } from "@/components/event-notification-centre";
export const dynamic="force-dynamic";
export const metadata={title:"Event notification centre",robots:{index:false,follow:false}};
export default async function Page({params}:{params:Promise<{eventId:string}>}){const actor=await currentActor();if(!actor)redirect("/login?portal=admin");if(!hasPermission(actor.roles,"events:manage"))notFound();const {eventId}=await params;if(!/^[a-f0-9-]{36}$/i.test(eventId)||!(await getDatabase().query("SELECT id FROM tpa.events WHERE id=$1 AND deleted_at IS NULL",[eventId])).rowCount)notFound();return <main id="main" className="workspace-main workspace-page"><div className="workspace-body"><EventNotificationCentre eventId={eventId}/></div></main>;}
