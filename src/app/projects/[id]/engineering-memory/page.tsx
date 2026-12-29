import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { projectAccessWhere } from "@/lib/authz";
import { notFound, redirect } from "next/navigation";
import { VerificationMemoryView } from "@/components/dashboard/VerificationMemoryView";
export const dynamic="force-dynamic";
export default async function EngineeringMemoryPage({params}:{params:Promise<{id:string}>}){
 const session=await auth();if(!session?.user?.id)redirect("/login");const {id}=await params;
 const project=await prisma.project.findFirst({where:{id,...projectAccessWhere(session.user.id)},select:{id:true}});if(!project)notFound();
 return <VerificationMemoryView projectId={id} initialTab="memory"/>;
}