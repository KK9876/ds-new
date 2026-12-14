const games = new Set(["ttt", "connect4", "memory", "snakes"]);
const ttl = 24 * 60 * 60 * 1000;
const ladders = {1:38,4:14,9:31,21:42,28:84,36:44,51:67,71:91};
const snakes = {16:6,47:26,49:11,56:53,62:19,87:24,93:73,99:78};
const json = (body, status = 200) => Response.json(body, {status, headers: {"Cache-Control":"no-store"}});
const secret = () => crypto.randomUUID() + crypto.randomUUID();
async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    byte => byte.toString(16).padStart(2,"0")).join("");
}
function randomInt(max) {
  const values = new Uint32Array(1);
  const ceiling = 2 ** 32 - 2 ** 32 % max;
  do { crypto.getRandomValues(values); } while (values[0] >= ceiling);
  return values[0] % max;
}
function initial(game, pairs) {
  const state = {turn:1, winner:null};
  if(game === "ttt" || game === "connect4") state.board = Array(game === "ttt" ? 9 : 42).fill(0);
  if(game === "snakes") Object.assign(state,{squares:[0,0],roll:null});
  if(game === "memory"){
    const size = [6,8,12].includes(pairs) ? pairs : 6;
    state.deck = Array.from({length:size*2},(_,index)=>index%size);
    for(let i=state.deck.length-1;i>0;i--){
      const j=randomInt(i+1);
      [state.deck[i],state.deck[j]]=[state.deck[j],state.deck[i]];
    }
    Object.assign(state,{open:[],matched:[],scores:[0,0],until:0});
  }
  return state;
}
function lineWinner(board, cell, columns, rows, target) {
  const col=cell%columns, row=Math.floor(cell/columns), player=board[cell];
  return [[1,0],[0,1],[1,1],[1,-1]].some(([dx,dy])=>{
    let count=1;
    for(const sign of [-1,1]){
      let x=col+dx*sign,y=row+dy*sign;
      while(x>=0&&x<columns&&y>=0&&y<rows&&board[y*columns+x]===player){
        count++;x+=dx*sign;y+=dy*sign;
      }
    }
    return count>=target;
  });
}
function play(game, state, player, move, now) {
  if(state.winner!==null || state.turn!==player) return false;
  if(game==="snakes"){
    const roll=randomInt(6)+1, from=state.squares[player-1], landed=from+roll;
    const to=landed>100 ? from : (ladders[landed]||snakes[landed]||landed);
    state.squares[player-1]=to;
    state.roll={player,value:roll,from,to};
    if(to===100) state.winner=player;
  } else if(game==="memory"){
    if(state.until>now) return false;
    if(state.until){state.open=[];state.until=0;}
    if(!Number.isInteger(move)||move<0||move>=state.deck.length||state.open.includes(move)||state.matched.includes(move)) return false;
    state.open.push(move);
    if(state.open.length===1) return true;
    const [a,b]=state.open;
    if(state.deck[a]===state.deck[b]){
      state.matched.push(a,b);state.scores[player-1]++;state.open=[];
      if(state.matched.length===state.deck.length) state.winner=state.scores[0]===state.scores[1]?0:(state.scores[0]>state.scores[1]?1:2);
      return true;
    }
    state.until=now+1100;
  } else {
    const columns=game==="ttt"?3:7, rows=game==="ttt"?3:6;
    if(!Number.isInteger(move)||move<0||move>=(game==="ttt"?9:columns)) return false;
    let cell=move;
    if(game==="connect4"){
      cell=-1;
      for(let row=rows-1;row>=0;row--) if(!state.board[row*columns+move]){cell=row*columns+move;break;}
    }
    if(cell<0||state.board[cell]) return false;
    state.board[cell]=player;
    if(lineWinner(state.board,cell,columns,rows,game==="ttt"?3:4)) state.winner=player;
    else if(state.board.every(Boolean)) state.winner=0;
  }
  if(state.winner===null)state.turn=3-player;
  return true;
}
function publicRoom(row, player, now) {
  const state=JSON.parse(row.state);
  if(row.game==="memory"){
    const open=state.until && state.until<=now ? [] : state.open;
    state.blocked=state.until>now;
    state.cards=state.deck.map((face,i)=>state.matched.includes(i)||open.includes(i)?face:null);
    delete state.deck;
    state.open=open;
  }
  return {id:row.id,game:row.game,player,joined:Boolean(row.guest_hash),revision:row.revision,state};
}
async function body(request){
  try{
    if(request.headers.get("Content-Type")?.split(";")[0]!=="application/json") return null;
    const reader=request.body?.getReader();
    if(!reader)return null;
    const chunks=[];let size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>1024){await reader.cancel();return null;}
      chunks.push(value);
    }
    return JSON.parse(await new Blob(chunks).text());
  }catch{return null;}
}
export async function gameRoomApi(request, env, pathname){
  const now=Date.now();
  if(request.method==="POST"&&request.headers.get("Origin")!==new URL(request.url).origin) return json({error:"Open DilSeCanvas to play."},403);
  if(pathname==="/api/game-rooms"&&request.method==="POST"){
    const input=await body(request);
    if(!games.has(input?.game)) return json({error:"Choose a game that supports online play."},400);
    const id=crypto.randomUUID(), token=secret();
    const row={id,game:input.game,revision:0,guest_hash:null,state:JSON.stringify(initial(input.game,input.pairs))};
    await env.DB.prepare("INSERT INTO game_rooms (id, game, host_hash, state, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id,row.game,await digest(token),row.state,now+ttl).run();
    return json({...publicRoom(row,1,now),token},201);
  }
  const match=pathname.match(/^\/api\/game-rooms\/([a-f0-9-]{36})(?:\/(join|move))?$/);
  if(!match)return json({error:"Room unavailable."},404);
  const [,id,action]=match;
  const row=await env.DB.prepare("SELECT * FROM game_rooms WHERE id=? AND expires_at>?").bind(id,now).first();
  if(!row)return json({error:"This game link has expired or is unavailable."},404);
  const raw=request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9-]{72})$/)?.[1];
  const hash=raw?await digest(raw):null;
  const player=hash===row.host_hash?1:(hash&&hash===row.guest_hash?2:0);
  if(action==="join"&&request.method==="POST"){
    if(player)return json(publicRoom(row,player,now));
    const token=secret();
    const joined=await env.DB.prepare("UPDATE game_rooms SET guest_hash=?, revision=revision+1 WHERE id=? AND guest_hash IS NULL AND expires_at>? RETURNING *")
      .bind(await digest(token),id,now).first();
    return joined?json({...publicRoom(joined,2,now),token}):json({error:"This room already has two players."},409);
  }
  if(!player)return json({error:"Join this game from the invite link first."},403);
  if(!action&&request.method==="GET")return json(publicRoom(row,player,now));
  if(action==="move"&&request.method==="POST"){
    const input=await body(request),state=JSON.parse(row.state);
    if(!row.guest_hash||input?.revision!==row.revision||!play(row.game,state,player,input.move,now))
      return json({error:"That move is not available. Try again on your turn."},409);
    const updated=await env.DB.prepare("UPDATE game_rooms SET state=?, revision=revision+1 WHERE id=? AND revision=? AND expires_at>? RETURNING *")
      .bind(JSON.stringify(state),id,row.revision,now).first();
    return updated?json(publicRoom(updated,player,now)):json({error:"The room changed. Try again."},409);
  }
  return json({error:"Room unavailable."},404);
}
export async function cleanGameRooms(env){
  await env.DB.prepare("DELETE FROM game_rooms WHERE id IN (SELECT id FROM game_rooms WHERE expires_at<=? LIMIT 500)").bind(Date.now()).run();
}
