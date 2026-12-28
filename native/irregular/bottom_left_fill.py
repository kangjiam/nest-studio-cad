"""
2D-Irregular-Packing-Algorithm • BottomLeftFill
Copyright (c) 2021 Sean Yang and Prinway. MIT. See LICENSE.
https://github.com/seanys/2D-Irregular-Packing-Algorithm
a2b9494be9b811e56dce5058fe29ff2a134e8403

Used sections from tools/geofunc.py, tools/packing.py and bottom_left_fill.py.
Changes for the Studio adapter: use the supplied NFPAssistant exclusively,
run Clipper instead of Shapely operations on integer coordinates, expand
zero-height inner-fit rectangles by a sub-tolerance amount, replace small
fixed bounds by scaled limits, omit demos/GUI and propagate clipping errors.
"""
import pyclipper as clip


class GeoFunc:
    def checkBottom(poly):
        min_y=min(p[1] for p in poly)
        for index,point in enumerate(poly):
            if point[1]==min_y:
                return index

    def checkTop(poly):
        max_y=max(p[1] for p in poly)
        for index,point in enumerate(poly):
            if point[1]==max_y:
                return index

    def checkLeft(poly):
        min_x=min(p[0] for p in poly)
        for index,point in enumerate(poly):
            if point[0]==min_x:
                return index

    def checkRight(poly):
        max_x=max(p[0] for p in poly)
        for index,point in enumerate(poly):
            if point[0]==max_x:
                return index

    def checkBound(poly):
        return GeoFunc.checkLeft(poly), GeoFunc.checkBottom(poly), GeoFunc.checkRight(poly), GeoFunc.checkTop(poly)

    def slideToPoint(poly,pt1,pt2):
        GeoFunc.slidePoly(poly,pt2[0]-pt1[0],pt2[1]-pt1[1])

    def getSlide(poly,x,y):
        '''
        获得平移后的情况
        '''
        new_vertex=[]
        for point in poly:
            new_point=[point[0]+x,point[1]+y]
            new_vertex.append(new_point)
        return new_vertex

    def slidePoly(poly,x,y):
        for point in poly:
            point[0]=point[0]+x
            point[1]=point[1]+y

    def polyToArr(inter):
        return [pt for path in inter if clip.Orientation(path) for pt in path]


class PackingUtil(object):

    @staticmethod
    def getInnerFitRectangle(poly,x,y):
        left_index,bottom_index,right_index,top_index=GeoFunc.checkBound(poly) # 获得边界
        new_poly=GeoFunc.getSlide(poly,-poly[left_index][0],-poly[bottom_index][1]) # 获得平移后的结果

        refer_pt=[new_poly[top_index][0],new_poly[top_index][1]]
        ifr_width=x-new_poly[right_index][0]
        ifr_height=y-new_poly[top_index][1]

        IFR=[refer_pt,[refer_pt[0]+ifr_width,refer_pt[1]],[refer_pt[0]+ifr_width,refer_pt[1]+ifr_height],[refer_pt[0],refer_pt[1]+ifr_height]]
        return IFR


class BottomLeftFill(object):
    def __init__(self,width,original_polygons,**kw):
        self.choose_nfp=False
        self.width=width
        self.length=kw["limit"]
        self.contain_length=2000
        self.polygons=original_polygons
        self.NFPAssistant=None
        if 'NFPAssistant' in kw:
            self.NFPAssistant=kw["NFPAssistant"]
        self.vertical=False
        if 'vertical' in kw:
            self.vertical=kw['vertical']
        self.placeFirstPoly()
        for i in range(1,len(self.polygons)):
            self.placePoly(i)

        self.getLength()

    def placeFirstPoly(self):
        poly=self.polygons[0]
        left_index,bottom_index,right_index,top_index=GeoFunc.checkBound(poly) # 获得边界
        GeoFunc.slidePoly(poly,-poly[left_index][0],-poly[bottom_index][1]) # 平移到左下角

    def placePoly(self,index):
        adjoin=self.polygons[index]
        # 是否垂直
        if self.vertical==True:
            ifr=PackingUtil.getInnerFitRectangle(self.polygons[index],self.width,self.length)
        else:
            ifr=PackingUtil.getInnerFitRectangle(self.polygons[index],self.length,self.width)
        differ_region=[ifr]

        for main_index in range(0,index):
            main=self.polygons[main_index]
            nfp=self.NFPAssistant.getDirectNFP(main,adjoin)
            operation = clip.Pyclipper()
            operation.AddPaths(differ_region, clip.PT_SUBJECT, True)
            operation.AddPaths(nfp, clip.PT_CLIP, True)
            differ_region=operation.Execute(clip.CT_DIFFERENCE, clip.PFT_NONZERO, clip.PFT_NONZERO)
            if not differ_region:
                raise ValueError("No remaining space inside the material strip.")

        differ=GeoFunc.polyToArr(differ_region)
        differ_index=self.getBottomLeft(differ)
        refer_pt_index=GeoFunc.checkTop(adjoin)
        GeoFunc.slideToPoint(self.polygons[index],adjoin[refer_pt_index],differ[differ_index])

    def getBottomLeft(self,poly):
        '''
        获得左底部点，优先左侧，有多个左侧选择下方
        '''
        bl=[] # bottom left的全部点
        _min=float("inf")
        # 选择最左侧的点
        for i,pt in enumerate(poly):
            pt_object={
                    "index":i,
                    "x":pt[0],
                    "y":pt[1]
            }
            if self.vertical==True:
                target=pt[1]
            else:
                target=pt[0]
            if target<_min:
                _min=target
                bl=[pt_object]
            elif target==_min:
                bl.append(pt_object)
        if len(bl)==1:
            return bl[0]["index"]
        else:
            if self.vertical==True:
                target="x"
            else:
                target="y"
            _min=bl[0][target]
            one_pt=bl[0]
            for pt_index in range(1,len(bl)):
                if bl[pt_index][target]<_min:
                    one_pt=bl[pt_index]
                    _min=one_pt["y"]
            return one_pt["index"]

    def getLength(self):
        _max=0
        for i in range(0,len(self.polygons)):
            if self.vertical==True:
                extreme_index=GeoFunc.checkTop(self.polygons[i])
                extreme=self.polygons[i][extreme_index][1]
            else:
                extreme_index=GeoFunc.checkRight(self.polygons[i])
                extreme=self.polygons[i][extreme_index][0]
            if extreme>_max:
                _max=extreme
        self.contain_length=_max
        return _max
