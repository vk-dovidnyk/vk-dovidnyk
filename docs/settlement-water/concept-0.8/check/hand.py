# Незалежний рахунок контрольних прикладів: лише вхідні числа, таблиці ДБН-74, ДБН-64 і CSV типових графіків. Ядра макета не читає.
import csv,json,datetime as dt
T=list(csv.DictReader(open('../../typical-graphs.csv')))
P=lambda k:[float(r[k]) for r in T]
def g(k,q): p=P(k);s=sum(p);return [q*x/s for x in p]
add=lambda *a:[sum(x) for x in zip(*a)]
def w3(u,n=3): return max(sum(u[(h+i)%24] for i in range(n)) for h in range(24))
def rng(a,b):
    v=0;l=[0]
    for x,y in zip(a,b): v+=x-y;l.append(v)
    return max(l)-min(l)
def f(x,d=2): return f'{x:.{d}f}'.replace('.',',')
W={}
# 1. Село без будівель. β(2000): 1,8 (1,5 тис.) і 1,6 (2,5 тис.)
b=1.8+(1.6-1.8)*(2-1.5)/(2.5-1.5); avg=2000*140/1000; d=avg*1.2*1.1; u=g('K_2',d); s=w3(u)
W['1']=dict(beta=b,K=1.2*b,avg=avg*1.1,day=d,hour=max(u),tower=rng([d/24]*24,u),ten=(max(u)+36)/6,fire=3.6*10*3+s,drink=.7*d/24*8,add=0,contact=d/24*.5,year=avg*1.1*365)
W['1 t']=dict(hour=f'{f(d)} · {f(max(P("K_2")))} %',fire=f'3,6 · 10 · 3 + {f(s)}',ten=f'({f(max(u))} + 3,6 · 10) / 6',drink=f'0,7 · {f(d)} / 24 · 8',contact=f'{f(d/24)} · 30 / 60',tower='найбільша накопичена різниця за 24 год')
# 2. Дві забудови, одна зона. β спільне для 8000
b=1.4+(1.3-1.4)*(8-6)/4; q1=3000*125/1000*1.3; q2=5000*210/1000*1.2; u=[x*1.1 for x in add(g('K_1.8',q1),g('K_1.7',q2))]
b1=1.6+(1.5-1.6)*(3-2.5)/1.5; b2=1.5+(1.4-1.5)*(5-4)/2; un=[x*1.1 for x in add(g('K_2',q1),g('K_1.7',q2))]
W['2']=dict(beta=b,K1=1.3*b,K2=1.2*b,day=(q1+q2)*1.1,hour=max(u),own1=1.3*b1,own2=1.2*b2,ownhour=max(un))
# 3б. Спільний РЧВ двох зон без підприємства
bA=1.3-.1*.2; bB=1.3-.1*.4; qa=12000*130/1000*1.2; qb=14000*200/1000*1.2; u=[x*1.1 for x in add(g('K_1.5',qa),g('K_1.5',qb))]; s=w3(u)
W['3']=dict(bA=bA,bB=bB,KA=1.2*bA,KB=1.2*bB,qall=2*(25+5),qz=2*(10+5)+2*(15+5),all=3.6*60*3+s,zones=3.6*70*3+s)
# 4. Підприємство, 3 зміни по 8 год від 8:00
C=[0,6.25,12.5,12.5,18.75,6.25,12.5,12.5,18.75]; HO=[0]+[12.05]*7+[15.65]
sh=[(120,100,40,10),(90,80,30,8),(60,60,20,6)]
def plant(six):
    u=[0]*24;h=[0]*24;t=[0]*24
    for k,(te,c,ho,n) in enumerate(sh):
        a=8+8*k
        for i in range(8): t[(a+i)%24]+=te/8
        for i in range(9): h[(a+i)%24]+=c*.025*C[i]/100
        if six:
            for i in range(1,7): h[(a+i)%24]+=ho*.045/6
        else:
            for i in range(9): h[(a+i)%24]+=ho*.045*HO[i]/100
        u[(a+8)%24]+=n*.5
    return add(u,h,t),t
u,t=plant(0);us,_=plant(1);cold=.025*240;hot=.045*90;wash=.5*24;day=270+cold+hot+wash
W['4']=dict(cold=cold,hot=hot,wash=wash,day=day,hour=max(u),hh=u.index(max(u)),h10=u[10],h10six=us[10],q=40,fire=3.6*40*3+w3(t),drink=.7*(cold+hot+wash)/24*12,work=12*5,add=0,add45=3.6*50*3+w3(t))
W['4 t']=dict(fire=f'3,6 · 40 · 3 + {f(w3(t))}, без побутових потреб і душів (п. 6.2.10)',add45=f'3,6 · 50 · 3 + {f(w3(t))}',hour=f'15 технологія + 3 душі третьої зміни + {f(max(u)-18)} її працівники')
# 7. Забудова й три будівлі
b=1.6-.1*(3.18-2.5)/1.5; u0=add(g('K_2',3000*.15*1.3),g('K_2',42.3*1.3)); sc=[8.4/8 if 8<=h<16 else 0 for h in range(24)]; ki=g('kinder',4.8); ki[5]+=1.8
bl=add(g('K_2',42.3*1.3),sc,ki); u=[x*1.1 for x in add(u0,sc,ki)]; base=585+54.99+8.4+6.6
W['7']=dict(beta=b,K=1.3*b,blds=42.3*1.3+15,day=base*1.1,hour=max(u),peaks=4.595+8.032+4.556,together=max(bl),off=(base-54.99)*1.1,twice=54.99*1.1)
# 8. Полив і технічна вода
b=1.5-.1*.5; q=5000*.16*1.2; ho=g('K_1.7',q); wa=[20 if 4<=h<7 else 0 for h in range(24)]; u=[x*1.1 for x in add(ho,wa)]
off=sum((dt.date(2027,m,1)-dt.date(2027,m,1)).days for m in range(1,13))
ndays=(dt.date(2027,10,1)-dt.date(2027,4,1)).days
W['8']=dict(K=1.2*b,net=(q+60)*1.1,sep=120,h4=u[4],hour=max(u),hh=u.index(max(u)),year=(800*365+60*ndays)*1.1,days=ndays,bad=[x*1.1 for x in add(ho,[60 if h==12 else 0 for h in range(24)])][12])
json.dump(W,open('expected.json','w'),ensure_ascii=False)
for k in W: print(k,{a:(round(x,4) if isinstance(x,float) else x) for a,x in W[k].items()})
