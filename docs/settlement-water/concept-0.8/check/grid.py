import json,datetime as dt
d=json.load(open('grid.json'));bad=0
# табл. 3: межа (тис.), пожеж, до 2 пов., 3+ пов.
T=[(1,1,5,10),(5,1,10,10),(10,1,10,15),(25,2,10,15),(50,2,20,25),(100,2,25,35),(200,3,None,40)]
for N,ha,hi,a,b,q,c in d['g']:
    k,lo,up=next((k,l,u) for m,k,l,u in T if N<=m*1000); t=(up if hi or lo is None else lo)+5; p1=a+5; p2=b if b is not None else p1
    if N<=25000:
        if ha>150: w=max(p1+p2,2*t)
        elif N<=10000: w=max(p1,t)
        else: w=p1+t
    else:
        P=p1 if ha<=150 else p1+p2; M=k*t; w=max(P,M)+min(P,M)/2
    if q is None or abs(w-q)>1e-9: bad+=1;print('DIFF',N,ha,hi,a,b,q,w)
print('6.2.12 grid',len(d['g']),'bad',bad);bad=0
for y,c,days in d['Y']:
    st=[]
    for x in c.get('stops','').replace(',',';').replace('–','-').split(';'):
        if x.strip():
            z=[tuple(int(v) for v in q.strip().split('.'))[::-1] for q in x.split('-')];st.append((z[0],z[-1]))
    w=[0]*12;t=dt.date(y,1,1)
    while t.year==y:
        m=t.month;k=(t.month,t.day);im=c['from']<=m<=c['to'] if c['from']<=c['to'] else m>=c['from'] or m<=c['to']
        off=any((A<=k<=B) if A<=B else (k>=A or k<=B) for A,B in st)
        if im and t.weekday()<c['week'] and not off: w[m-1]+=1
        t+=dt.timedelta(1)
    if w!=days: bad+=1;print('YEAR',y,c,w,days)
print('calendar',len(d['Y']),'bad',bad)
