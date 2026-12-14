"use strict";

let pgRoom = null;

function pgRoomStop(){
  if(pgRoom) clearTimeout(pgRoom.timer);
  pgRoom=null;
}

function pgRoomStorage(id, token){
  try{
    const key="dilsecanvas-room-"+id;
    if(token) sessionStorage.setItem(key,token);
    return sessionStorage.getItem(key);
  }catch{return null;}
}

async function pgRoomRequest(path, data, token){
  const headers={};
  if(token) headers.Authorization="Bearer "+token;
  const options={headers};
  if(data!==undefined){
    headers["Content-Type"]="application/json";
    options.method="POST";options.body=JSON.stringify(data);
  }
  const response=await fetch("/api/game-rooms"+path,options);
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(result.error||"Could not connect to the game."),{status:response.status});
  return result;
}

function pgRoomShell(){
  pgRoomStop();
  pgClearTimers();
  pgShowStage();
  const arena=pgArena();
  arena.innerHTML='<div class="pg-head"><span class="pg-status" data-room-status role="status"></span></div><div class="pg-arena" data-room-body></div>';
  const context={status:arena.querySelector("[data-room-status]"),body:arena.querySelector("[data-room-body]")};
  pgRoom=context;
  return context;
}

async function pgFriendPanel(game){
  const context=pgRoomShell();
  context.status.textContent="Creating your invite link…";
  try{
    const pairs={easy:6,medium:8,hard:12}[PG.difficulty.memory];
    const result=await pgRoomRequest("",{game:game.key,pairs});
    if(pgRoom!==context)return;
    context.token=result.token;
    pgRoomStorage(result.id,result.token);
    syncHash("#/play/"+result.id);
    pgRoomSetup(context,result);
  }catch(error){
    if(pgRoom===context)context.status.textContent=error.message;
  }
}

async function pgRoomOpen(id){
  if(pgRoom?.id===id)return;
  const context=pgRoomShell();
  context.id=id;
  document.getElementById("gameStageTitle").textContent="Play with a friend";
  document.getElementById("gameStageBlurb").textContent="";
  const token=pgRoomStorage(id);
  if(token){
    context.status.textContent="Connecting to the room…";
    try{
      const result=await pgRoomRequest("/"+id,undefined,token);
      if(pgRoom!==context)return;
      context.token=token;
      pgRoomSetup(context,result);
    }catch(error){if(pgRoom===context)context.status.textContent=error.message;}
    return;
  }
  context.body.innerHTML='<button type="button" class="btn btn-coral">Join game</button>';
  const join=context.body.querySelector("button");
  join.onclick=async()=>{
    join.disabled=true;
    try{
      const result=await pgRoomRequest("/"+id+"/join",{});
      if(pgRoom!==context)return;
      context.token=result.token;
      pgRoomStorage(id,result.token);
      pgRoomSetup(context,result);
    }catch(error){
      if(pgRoom===context){context.status.textContent=error.message;join.disabled=false;}
    }
  };
}

function pgRoomSetup(context, result){
  context.id=result.id;
  const game=playGameByKey(result.game);
  document.getElementById("gameStageTitle").textContent=game.t;
  document.getElementById("gameStageBlurb").textContent="Online game for two players";
  context.body.innerHTML='<div class="pg-room-link"><input type="text" readonly aria-label="Invite link"><button class="btn btn-ghost btn-sm" type="button">Copy invite link</button></div><div data-room-board></div><div class="pg-room-footer" data-room-end hidden>'+pgExploreButton()+'</div>';
  const link=context.body.querySelector("input");
  link.value=new URL("/#/play/"+result.id,location.origin).href;
  context.body.querySelector("button").onclick=()=>copyText(link.value,"Invite link copied.");
  context.board=context.body.querySelector("[data-room-board]");
  if(result.game==="snakes")context.drawSnakes=pgSnakes(context.board,()=>pgRoomMove(context,null));
  pgRoomRender(context,result);
  pgRoomPoll(context);
}

function pgRoomRender(context, room){
  if(context.room && room.revision<context.room.revision)return;
  context.room=room;
  const {state,player}=room;
  const available=room.joined&&state.winner===null&&state.turn===player&&!context.busy&&!state.blocked;
  const win=state.winner;
  context.body.querySelector("[data-room-end]").hidden=win===null;
  const label=room.game==="ttt"?(player===1?"X":"O"):"Player "+player;
  const score=state.scores?" Pairs: "+state.scores.join("–")+".":"";
  context.status.textContent=label+" · "+(!room.joined?"Waiting for a friend to join.":win===0?"Draw.":win!==null?(win===player?"You won!":"Your friend won."):state.turn===player?"Your turn.":"Your friend’s turn.")+score;
  if(context.drawSnakes){context.drawSnakes(room,available);return;}
  const values=state.cards||state.board;
  const columns=room.game==="memory"?(values.length===24?6:4):(room.game==="ttt"?3:7);
  const symbols=["♥","★","☾","✿","♫","◆","●","♣","⚑","☀","♛","✦"];
  if(!context.cells){
    context.board.className=room.game==="memory"?"pg-online-board pg-mem":
      room.game==="ttt"?"pg-online-board pg-ttt":
        "pg-online-board pg-c4-board pg-online-c4";
    context.board.style.gridTemplateColumns="repeat("+columns+",minmax(0,1fr))";
    context.cells=values.map((_,index)=>{
      const cell=document.createElement("button");
      cell.type="button";
      cell.className=room.game==="memory"?"pg-mcard":room.game==="ttt"?"pg-ttt-cell":"pg-c4-hole";
      if(room.game==="memory")cell.innerHTML='<span class="pg-mcard-in"><span class="pg-mcard-back">✦</span><span class="pg-mcard-face"></span></span>';
      cell.onclick=()=>pgRoomMove(context,room.game==="connect4"?index%7:index);
      context.board.append(cell);
      return cell;
    });
  }
  context.cells.forEach((cell,i)=>{
    const value=values[i],memory=room.game==="memory";
    if(memory){
      if(value!==null){
        const face=cell.querySelector(".pg-mcard-face");
        face.textContent=symbols[value];
        face.style.color=PG_MEM_COLORS[value];
      }
      cell.classList.toggle("up",value!==null);
      cell.classList.toggle("hit",state.matched.includes(i));
    }else if(cell.dataset.pawn!==String(value)){
      cell.dataset.pawn=String(value);
      cell.innerHTML=value?(room.game==="ttt"
        ? '<span class="pg-piece '+(value===1?'x':'o')+' drop">'+(value===1?'X':'O')+'</span>'
        : '<span class="pg-c4-disc '+(value===1?'you':'cpu')+'"></span>'):"";
    }
    cell.setAttribute("aria-label",memory?"Card "+(i+1)+(value===null?"":", "+symbols[value]):
      room.game==="connect4"?"Column "+(i%7+1)+(value?", player "+value:""):"Square "+(i+1)+(value?", "+cell.textContent:""));
    cell.disabled=!available||(memory?value!==null:room.game==="ttt"?Boolean(value):Boolean(values[i%7]));
  });
}

function pgRoomPoll(context){
  clearTimeout(context.timer);
  context.timer=setTimeout(async()=>{
    if(pgRoom!==context)return;
    try{
      if(!context.busy){
        const room=await pgRoomRequest("/"+context.id,undefined,context.token);
        if(pgRoom!==context)return;
        if(!context.busy)pgRoomRender(context,room);
      }
    }catch(error){
      if(pgRoom!==context)return;
      context.status.textContent=error.message;
      if(error.status===403||error.status===404){context.board.replaceChildren();return;}
    }
    if(pgRoom===context&&context.room.state.winner===null)pgRoomPoll(context);
  },1250);
}

async function pgRoomMove(context, move){
  if(pgRoom!==context||context.busy)return;
  context.busy=true;
  pgRoomRender(context,context.room);
  try{
    const room=await pgRoomRequest("/"+context.id+"/move",{revision:context.room.revision,move},context.token);
    if(pgRoom===context){context.busy=false;pgRoomRender(context,room);}
  }catch(error){
    if(pgRoom===context){context.busy=false;pgRoomRender(context,context.room);context.status.textContent=error.message;}
  }
}

function pgPicture(zone){
  const pictures=[["assets/photos/coffee.webp","Coffee date"],["assets/photos/kite.webp","Kites in the sky"],["assets/photos/mother.webp","Flowers in the garden"],["assets/photos/night-sky.jpg","Starry night"]];
  zone.innerHTML='<div class="pg-picture-controls"><label>Picture <select data-picture></select></label><label>Grid <select data-size><option value="2">2 × 2</option><option value="3" selected>3 × 3</option><option value="4">4 × 4</option></select></label><button type="button" class="btn btn-coral" data-start>Start puzzle</button></div><p class="pg-note" role="status" data-status>Choose a picture and grid size.</p><div class="pg-picture-board" data-board hidden></div>';
  const select=zone.querySelector("[data-picture]");
  for(const [id,name] of pictures)select.add(new Option(name,id));
  const size=zone.querySelector("[data-size]"),start=zone.querySelector("[data-start]");
  const board=zone.querySelector("[data-board]"),status=zone.querySelector("[data-status]");
  board.style.display="none";
  let run=0;
  start.onclick=async()=>{
    const attempt=++run;
    pgClearTimers();
    zone.querySelector("[data-explore-games]")?.remove();
    const n=Number(size.value),source=select.value,image=new Image();
    image.src=source;image.alt=select.selectedOptions[0].textContent;
    start.disabled=true;status.textContent="Loading picture…";
    try{await image.decode();}catch{
      if(zone.isConnected&&attempt===run){status.textContent="The picture could not load. Try another.";start.disabled=false;}
      return;
    }
    if(!zone.isConnected||attempt!==run)return;
    board.hidden=false;board.style.display="grid";board.style.gridTemplateColumns="1fr";board.replaceChildren(image);
    select.disabled=size.disabled=true;
    const deadline=performance.now()+15000;
    function count(){
      if(!zone.isConnected||attempt!==run)return;
      const seconds=Math.ceil((deadline-performance.now())/1000);
      if(seconds<=0){puzzle(n,source);return;}
      status.textContent="Study the picture · "+seconds+" seconds";
      pgLater(count,250);
    }
    count();
  };
  function puzzle(n,source){
    const order=Array.from({length:n*n},(_,i)=>i);
    do{
      for(let i=order.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [order[i],order[j]]=[order[j],order[i]];
      }
    }while(order.every((value,i)=>value===i));
    let selected=-1;
    status.textContent="Tap two tiles to swap them.";
    board.style.gridTemplateColumns="repeat("+n+",minmax(0,1fr))";
    const cells=order.map((_,i)=>{
      const tile=document.createElement("button");
      tile.type="button";tile.className="pg-picture-tile";
      tile.style.backgroundImage="url("+JSON.stringify(source)+")";
      tile.style.backgroundSize=(n*100)+"% "+(n*100)+"%";
      tile.onclick=()=>{
        if(selected===i)selected=-1;
        else if(selected<0)selected=i;
        else{
          [order[selected],order[i]]=[order[i],order[selected]];selected=-1;
        }
        draw();
      };
      return tile;
    });
    function draw(){
      const solved=order.every((value,i)=>value===i);
      cells.forEach((tile,i)=>{
        const value=order[i];
        tile.style.backgroundPosition=(value%n)*100/(n-1)+"% "+Math.floor(value/n)*100/(n-1)+"%";
        tile.setAttribute("aria-pressed",String(selected===i));
        tile.setAttribute("aria-label","Tile "+(i+1)+", picture piece "+(value+1));
        tile.disabled=solved;
      });
      if(solved){
        status.textContent="Picture complete!";
        start.disabled=select.disabled=size.disabled=false;
        start.textContent="Play again";
        if(!zone.querySelector("[data-explore-games]")) board.insertAdjacentHTML("afterend",pgExploreButton());
        confetti(60);
      }
    }
    board.replaceChildren(...cells);draw();
  }
}
