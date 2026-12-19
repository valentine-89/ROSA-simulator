(function(root){
function definition(cameraId, name, targets) {
 if(!/^[A-Za-z0-9._-]{1,96}$/.test(cameraId))throw Error('INVALID_CAMERA');
 return {name,description:'Kho tự phục vụ · số dư nội bộ',source:`export default async function(input, rosa) {
 const phone=rosa.context?.user?.phone;
 if(!phone)throw Error('PHONE_REQUIRED');
 const camera_id=${JSON.stringify(cameraId)};
 const action=input.action;
 if(action==='status')return {rows:(await rosa.db.macro('retail-pilot-status',{camera_id,phone})).filter(row=>row.session_id)};
 if(action==='open') {
  const session=(await rosa.db.macro('retail-pilot-open',{camera_id,phone,request_id:input.requestId})).find(row=>row.session_id);
  if(!session || !['opening','open'].includes(session.state))return {ok:false,reason:'INSUFFICIENT_FUNDS_OR_BUSY'};
  const claim=(await rosa.db.macro('retail-pilot-unlock-claim',{shopping_id:session.session_id,phone})).find(row=>row.session_id);
  if(!claim)return {ok:true,session,already:true};
  try {
   const result=await rosa.page.command(${JSON.stringify(targets.control_page_id)},${JSON.stringify(targets.control_command_id)},{});
   if(!result.ok)throw Error('GATEWAY_UNCONFIRMED');
   return {ok:true,session_id:session.session_id,commandAcknowledged:true};
  } catch(error) {
   await rosa.db.macro('retail-pilot-fail',{shopping_id:session.session_id,phone,reason:'UNLOCK_UNKNOWN: check door before retry'});
   return {ok:false,session_id:session.session_id,reason:'UNLOCK_UNKNOWN'};
  }
 }
 if(action==='close') {
  const claim=(await rosa.db.macro('retail-pilot-close',{camera_id,phone})).find(row=>row.session_id);
  if(!claim)return {ok:true,already:true};
  try {
   const result=await rosa.page.command(${JSON.stringify(targets.count_page_id)},${JSON.stringify(targets.count_command_id)},{camera_id});
   if(result.already_running || !result.ok)throw Error('COUNT_UNCONFIRMED');
   return {ok:true,session_id:claim.session_id,countAccepted:true};
  } catch(error) {
   await rosa.db.macro('retail-pilot-fail',{shopping_id:claim.session_id,phone,reason:'COUNT_UNCONFIRMED: reconcile before retry'});
   return {ok:false,reason:'COUNT_UNCONFIRMED'};
  }
 }
 throw Error('INVALID_ACTION');
}`,inputSchema:{type:'object',properties:{action:{type:'string',enum:['open','close','status']},requestId:{type:'string',minLength:1,maxLength:96}},required:['action'],additionalProperties:false},outputSchema:{type:'object'},permissions:{macros:['retail-pilot-open','retail-pilot-unlock-claim','retail-pilot-close','retail-pilot-fail','retail-pilot-status'],reports:[],devices:{},pages:{[targets.control_page_id]:[targets.control_command_id],[targets.count_page_id]:[targets.count_command_id]}}};
}
root.retailPilotDefinition=definition;
})(globalThis);
