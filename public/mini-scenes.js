/* Illustrated props use percentage coordinates so they stay aligned with their hotspots. */
function toyPiece(style, x, y, width, height, properties, text) {
  return '<span class="toy-piece '+style+'" style="--x:'+x+'%;--y:'+y+'%;--w:'+width+
    '%;--h:'+height+'%;'+(properties||'')+'">'+(text||'')+'</span>';
}
function toyScene(label, art, controls, caption) {
  return '<div class="mini-scene toy-scene"><div class="toy-art" role="img" aria-label="'+label+'">'+
    art+'</div>'+(controls||'')+(caption ? '<span class="toy-label">'+caption+'</span>' : '')+'</div>';
}
function sceneChai(idx, final, idle) {
  var art=toyPiece('toy-ground',50,83,63,8)+toyPiece('toy-plate',50,78,60,15)+
    toyPiece('toy-tea',50,59,32,38)+toyPiece('toy-round toy-tea-top',50,40,32,13)+
    toyPiece('toy-silver toy-spoon'+(idx ? ' toy-stir' : ''),56,32,3,27)+steamFX(45,40,'');
  if(!idx && !idle) {
    [43,48,53].forEach(function(x,i){
      art+=toyPiece('toy-cream toy-sugar',x,38+i*2,3,4,'animation-delay:'+(i*.08)+'s');
    });
  }
  var stages=['Cheeni','Adrak','Elaichi','Doodh'];
  return toyScene('A glass of cutting chai with a silver spoon',art,
    final ? '' : hotBtn(55,32,'Interact with the chai',68),idle ? '' : stages[idx]);
}
function scenePakode(idx, final, idle) {
  var spots=[[37,66],[63,66],[50,59],[40,74],[60,74],[48,68],[69,72],[32,71]];
  var art=toyPiece('toy-wood',50,42,65,66)+toyPiece('toy-rain',50,42,59,58)+
    toyPiece('toy-silver',50,42,2,60)+toyPiece('toy-plate',50,72,72,27);
  var count=idle ? 3 : 4+idx;
  spots.slice(0,count).forEach(function(p,i){
    art+=toyPiece('toy-fritter'+(!idle && i===count-1 ? ' toy-dropped' : ''),p[0],p[1],17,13,'rotate:'+(i*21)+'deg');
  });
  return toyScene('Golden pakode on a plate beside a rainy window',art+steamFX(51,60,''),
    final ? '' : hotBtn(52,67,'Drop a pakoda on the plate',72),final ? 'Plate full' : '');
}
function sceneGolgappa(popped, final) {
  var spots=[[24,39],[54,23],[79,43],[68,68],[32,71]];
  var last=popped[popped.length-1];
  var art=toyPiece('toy-plate',50,52,94,83)+toyPiece('toy-round toy-silver',51,51,26,30)+
    toyPiece('toy-round toy-mint',51,49,21,24);
  [[35,24],[66,27],[44,32],[19,49],[31,50],[72,33],[85,54],[76,57],[20,63],
    [43,64],[56,67],[81,67],[26,73],[41,76],[53,77],[60,83],[72,79],[36,83],[48,86]].forEach(function(p,i){
    art+=toyPiece('toy-puri',p[0],p[1],14+(i%3),16+(i%4),'rotate:'+(i*27)+'deg');
  });
  var controls='';
  spots.forEach(function(p,i){
    if(i===last){
      art+=toyPiece('toy-puri toy-puri-pop',p[0],p[1],16,20);
      art+=toyPiece('toy-puri-crumbs',p[0],p[1],15,19);
    }else if(!final && !popped.includes(i)){
      art+=toyPiece('toy-puri',p[0],p[1],16,20,'rotate:'+(i*41)+'deg');
      controls+=hotBtn(p[0],p[1],'Pop golgappa '+(i+1),38,i);
    }
  });
  return toyScene('A full plate of golgappas with five notes hidden among them',art,controls,
    final ? 'All notes found' : (spots.length-popped.length)+' notes left');
}
function sceneMeter(idx, total, final, idle) {
  function stop(i){ return 25+i*60/(total-1); }
  var from=idx===0 ? 15 : stop(idx-1);
  var x=idle ? from : stop(idx);
  var art=toyPiece('toy-route',50,72,71,4);
  for(var i=0;i<total;i++) {
    art+=toyPiece('toy-round '+(!idle && i<=idx ? 'toy-rose' : 'toy-silver'),stop(i),72,5,7);
  }
  var auto=toyPiece('toy-gold',48,36,78,59,'--round:35% 38% 12% 12%')+
    toyPiece('toy-dark',58,36,51,31)+toyPiece('toy-mint',52,63,90,35)+
    toyPiece('toy-round toy-dark',22,79,24,33)+toyPiece('toy-round toy-dark',77,79,24,33)+
    toyPiece('toy-round toy-cream',92,57,13,19);
  art+='<span class="toy-auto" style="--x:'+x+'%;--from:'+from+'%">'+auto+'</span>';
  return toyScene('A green and yellow auto rickshaw on a four-stop route',art,
    final ? '' : hotBtn(x,50,'Take the auto to the next stop',62),
    'Meter ₹'+[0,40,85,130][idx]+(idle ? '' : idx===total-1 ? ' · Home ♥' : ' · Stop '+(idx+1)));
}
function sceneFM(idx, final, idle) {
  var freqs=['98.3','101.1','104.0','108.8'];
  var needle=idle ? 4 : 12.5+idx*25;
  var previous=idx===0 ? 4 : needle-25;
  var art=toyPiece('toy-ground',50,80,70,8)+toyPiece('toy-silver',71,32,2,41,'rotate:29deg')+
    toyPiece('toy-wood',50,54,75,48)+toyPiece('toy-speaker',32,57,24,25)+
    '<div class="toy-radio-scale" style="--needle-at:'+needle+'%;--needle-from:'+previous+'%">'+freqs.map(function(f,i){
      return '<span'+(!idle && i===idx ? ' class="tuned"' : '')+'>'+f+'</span>';
    }).join('')+'<i class="toy-needle" aria-hidden="true"></i></div>'+
    toyPiece('toy-round toy-gold',71,64,13,16)+toyPiece('toy-round toy-dark',57,64,6,8);
  return toyScene('A wooden FM radio with a brass tuning knob',art,
    final ? '' : hotBtn(71,64,'Turn the tuning knob',57),idle ? '' : freqs[idx]+' FM');
}
function sceneCricket(idx, total, final) {
  var art=toyPiece('toy-round toy-mint',50,66,89,39)+toyPiece('toy-round toy-cream',51,66,56,14);
  [23,27,31].forEach(function(x){ art+=toyPiece('toy-wood',x,56,2,28); });
  art+=toyPiece('toy-cricket-bat',46,52,10,49)+
    toyPiece('toy-round toy-rose toy-ball',87,68,7,10,'--tx:'+(77+idx*4)+'%');
  if(idx===total-1){
    art+=toyPiece('toy-gold toy-pop toy-symbol',73,38,20,25,'--duration:.9s;--round:12% 12% 50% 50%','★')+
      toyPiece('toy-gold toy-pop',73,53,6,11,'--duration:.9s')+toyPiece('toy-dark toy-pop',73,59,17,6,'--duration:.9s');
  }
  return toyScene('A cricket bat, stumps and a ball on a green pitch',art,
    final ? '' : hotBtn(53,65,'Play the next ball',63),idx===total-1 ? 'Player of the Match' : 'Ball '+(idx+1)+' of '+total);
}
function sceneTiffin(idx, final, idle) {
  var names=['Roti','Sabzi','The sweet'], food=['toy-cream','toy-mint','toy-gold'];
  var nextTier=idle ? 0 : Math.min(idx+1,2);
  var tierY=40+nextTier*17;
  var art=toyPiece('toy-ground',50,tierY+15,69,8);
  for(var i=nextTier;i>=0;i--){
    var y=40+i*17;
    var open=!idle && i<=idx;
    var lift=i===idx && open ? ' toy-lift' : '';
    var emerge=!idle && !open ? ' toy-tier-emerge' : '';
    art+=toyPiece('toy-silver toy-tier'+emerge,50,y,54,21);
    art+=toyPiece('toy-round '+(open ? 'toy-dark' : 'toy-silver')+emerge,50,y-8,54,12);
    if(open) {
      art+=toyPiece('toy-round '+food[i]+lift,50,y-7,26,7);
      art+=toyPiece('toy-round toy-silver'+lift,71,y-17,23,7,'rotate:-24deg');
    }else{
      art+=toyPiece('toy-silver toy-tiffin-handle'+emerge,50,y-13,18,6);
    }
  }
  return toyScene('A steel tiffin that reveals the next tier as it opens',art,
    final ? '' : hotBtn(50,tierY-6,'Open the next tiffin tier',56),
    idle ? '' : 'Tier '+(idx+1)+' · '+names[idx]);
}
function sceneHandi(idx, total, final) {
  var burst=idx===total-1;
  var art=toyPiece('toy-wood',50,20,2,31);
  if(burst) {
    art+=toyPiece('toy-clay toy-shell-left',50,54,55,57)+toyPiece('toy-clay toy-shell-right',50,54,55,57)+
      toyPiece('toy-round toy-cream toy-pop toy-symbol',50,54,23,31,'color:#ae3f61','♥');
  } else {
    art+=toyPiece('toy-clay',50,54,55,57)+toyPiece('toy-round toy-gold',50,38,50,10)+
      toyPiece('toy-wood toy-bat toy-swing',79,57,6,54,'animation-duration:.6s');
    if(idx>0) art+=toyPiece('toy-crack',43,54,13,24);
    if(idx>1) art+=toyPiece('toy-crack',59,65,12,24,'rotate:26deg');
  }
  return toyScene(burst ? 'The clay handi splits open to reveal makhan' : 'A clay dahi handi hanging from a rope',art,
    final ? '' : hotBtn(50,54,burst ? 'Reveal the makhan' : 'Hit the handi with the stick',74),
    burst ? 'Makhan found ♥' : 'Hit '+(idx+1)+' of '+total);
}
function sceneCinema(idx, final) {
  var ticket=toyPiece('toy-gold toy-ticket toy-symbol'+(idx===0 ? ' toy-take' : ''),50,51,75,42,'color:#6c3b40','★ ADMIT ONE ★');
  if(idx<0) return toyScene('A gold cinema ticket',ticket,hotBtn(50,51,'Take the ticket',82));
  var art=toyPiece('toy-dark',50,50,86,73)+toyPiece('toy-screen toy-symbol'+(idx===3 ? ' toy-pop' : ''),
    50,41,62,34,'color:#6b3b56'+(idx<3 ? ';filter:brightness(.48)' : ''),idx===3 ? '♥' : '');
  if(idx<2){
    var popcorn=idx===1 ? ' toy-take' : '';
    art+=toyPiece('toy-popcorn-box'+popcorn,50,66,24,25)+toyPiece('toy-popcorn-rim'+popcorn,50,54,25,11);
    [[41,51],[47,47],[53,47],[59,51],[44,54],[50,51],[56,54],[49,56],[54,55]].forEach(function(kernel,i){
      art+=toyPiece('toy-popcorn-kernel'+popcorn,kernel[0],kernel[1],7,8,'rotate:'+(i*39)+'deg');
    });
  } else {
    var seats=idx===2 ? ' toy-pop' : '';
    art+=toyPiece('toy-rose'+seats,40,76,17,22)+toyPiece('toy-rose'+seats,60,76,17,22);
    if(idx===3){
      art+=toyPiece('toy-cinema-person toy-mint',40,70,12,20)+toyPiece('toy-cinema-person toy-rose',60,70,12,20)+
        toyPiece('toy-round toy-cinema-head',40,59,8,11)+toyPiece('toy-round toy-cinema-head',60,59,8,11,'--hair:#694052');
      [37,47,56,65].forEach(function(x,i){
        art+='<span class="mini-heart toy-cinema-heart" style="left:'+x+'%;animation-delay:'+(i*.32)+'s">♥</span>';
      });
    }
  }
  if(idx===0) art+=ticket;
  var caption=['Ticket taken','Popcorn ready','Seats for two','Picture abhi baaki hai…'][idx];
  return toyScene(caption,art,final ? '' : hotBtn(50,[62,76,43][idx],'Continue the cinema evening',72),caption);
}
function sceneCarrom(idx, total, final, idle) {
  var starts=[[40,42],[57,41],[39,57],[56,57]], pockets=[[25,18],[75,18],[25,79],[75,79]];
  var c=starts[idx], p=pockets[idx];
  var art=toyPiece('toy-carrom',50,49,65,82)+toyPiece('toy-round toy-cream',50,49,23,28);
  pockets.forEach(function(pt,i){
    art+=toyPiece('toy-round toy-dark',pt[0],pt[1],7,9);
    if(i>=idx) art+=toyPiece('toy-round '+(i===3 ? 'toy-rose' : 'toy-gold')+(!idle && i===idx ? ' toy-slide' : ''),
      starts[i][0],starts[i][1],7,9,'--tx:'+p[0]+'%;--ty:'+p[1]+'%');
  });
  art+=toyPiece('toy-round toy-silver'+(idle ? '' : ' toy-strike'),50,72,9,12,'--tx:'+c[0]+'%;--ty:'+c[1]+'%');
  return toyScene('A wooden carrom board with a striker and four pockets',art,
    final ? '' : hotBtn(50,71,'Flick the striker at this coin',66),'Shot '+(idx+1)+' of '+total);
}
function sceneChuski(idx, final, idle) {
  var colour='#ba5c88';
  var licks=idle ? 0 : idx+1;
  var height=57-licks*8;
  var art=toyPiece('toy-ground',50,83,60,8)+toyPiece('toy-wood',50,66,6,31)+
    toyPiece('toy-ice',50,65-height/2,44-licks*4,height,'--flavour:'+colour);
  if(idx>0){
    art+=toyPiece('toy-round toy-drip',44,66,4,6,'--flavour:'+colour)+
      toyPiece('toy-round toy-drip',56,67,3,5,'--flavour:'+colour+';animation-delay:.45s');
  }
  return toyScene('A syrup-coloured ice gola melting on a wooden stick',art,
    final ? '' : hotBtn(50,49,'Take a lick of the chuski',72));
}
function illustratedTorchRoom() {
  return '<div class="torch-illustration" role="img" aria-label="An illustrated living room with a sofa, table and fridge">'+
    toyPiece('toy-wood',33,31,28,33)+toyPiece('toy-cream',33,31,23,27)+
    toyPiece('toy-mint',24,58,42,22)+toyPiece('toy-mint',24,69,49,18)+
    toyPiece('toy-rose',16,60,12,15,'rotate:-12deg')+toyPiece('toy-rose',33,60,12,15,'rotate:8deg')+
    toyPiece('toy-wood',56,76,5,22)+toyPiece('toy-round toy-wood',56,69,22,8)+
    toyPiece('toy-silver',83,52,22,57)+toyPiece('toy-dark',78,48,2,7)+
    toyPiece('toy-dark',78,59,2,8)+toyPiece('toy-rose',86,45,5,7,'rotate:8deg')+'</div>';
}
