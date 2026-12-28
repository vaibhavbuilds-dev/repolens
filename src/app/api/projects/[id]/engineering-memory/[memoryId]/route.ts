import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
const allowed=["proposed","accepted","superseded","rejected","deprecated"];
export async function PATCH(request:Request,context:{params:Promise<{id:string;memoryId:string}>}){
 const {id,memoryId}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const existing=await prisma.engineeringMemory.findFirst({where:{id:memoryId,projectId:id}});if(!existing)return NextResponse.json({error:{code:"MEMORY_NOT_FOUND",message:"Engineering memory not found."}},{status:404});
 const body=await request.json().catch(()=>({})) as {status?:string;stale?:boolean;title?:string;description?:string;reasoning?:string};const data:Record<string,unknown>={};
 if(body.status&&allowed.includes(body.status))data.status=body.status;if(typeof body.stale==="boolean")data.stale=body.stale;
 if(typeof body.title==="string"&&body.title.trim())data.title=body.title.trim().slice(0,180);
 if(typeof body.description==="string"&&body.description.trim())data.description=body.description.trim().slice(0,8000);
 if(typeof body.reasoning==="string")data.reasoning=body.reasoning.slice(0,8000);
 if(body.status==="accepted"){data.confidence="explicit";data.verifiedAt=new Date();}
 return NextResponse.json({memory:await prisma.engineeringMemory.update({where:{id:memoryId},data})});
}
export async function DELETE(_request:Request,context:{params:Promise<{id:string;memoryId:string}>}){
 const {id,memoryId}=await context.params;const access=await requireProjectAccess(id);if(!access.ok)return access.response;
 const deleted=await prisma.engineeringMemory.deleteMany({where:{id:memoryId,projectId:id}});if(!deleted.count)return NextResponse.json({error:{code:"MEMORY_NOT_FOUND",message:"Engineering memory not found."}},{status:404});
 return NextResponse.json({success:true});
}