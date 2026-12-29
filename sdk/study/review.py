"""Decode a completed blind ballot using its private experiment key."""
import argparse
import json
from pathlib import Path


def summarize(key, ballot):
    if ballot['run']!=key['run'] or len(ballot['answers'])!=len(key['answers']):
        raise ValueError('Wrong run or incomplete ballot')
    result=[]
    for i,(prompt,response) in enumerate(zip(key['answers'],ballot['answers'])):
        if prompt['index']!=i or response['index']!=i or response['choice'] not in ('0','1','same','tie'):
            raise ValueError('Unexpected response')
        if not 2<=response['seen']<=60 or response['ms']<0 or response['width']<=0 or response['dpr']<=0:
            raise ValueError('Invalid playback evidence')
        choice=response['choice']
        if choice in ('0','1'):
            choice='original' if int(choice)==prompt['original'] else 'candidate'
        result.append(dict(painting=prompt['painting'],candidate=prompt['candidate'],case=prompt['case'][0],
                           choice=choice,identical=prompt['source_hash']==prompt['candidate_hash'],
                           seen=response['seen'],ms=response['ms'],width=response['width'],dpr=response['dpr']))
    return result


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('key',type=Path)
    p.add_argument('ballot',type=Path)
    args=p.parse_args()
    print(json.dumps(summarize(json.loads(args.key.read_text()),json.loads(args.ballot.read_text())),indent=2))
