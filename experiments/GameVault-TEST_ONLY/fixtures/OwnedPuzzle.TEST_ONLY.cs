// TEST_ONLY — 자체 제작 검증 게임 / 운영 배포 금지
using System;
using System.Drawing;
using System.Media;
using System.Windows.Forms;

static class OwnedPuzzle {
    [STAThread] static void Main() {
        Application.EnableVisualStyles();
        var f = new Form { Text = "GameVault TEST_ONLY - owned puzzle", ClientSize = new Size(800, 450), KeyPreview = true };
        var text = new Label { Left = 16, Top = 16, Width = 760, Height = 70, Font = new Font("Arial", 16), Text = "TEST_ONLY: move with arrow keys or click a tile. Reach the green target." };
        f.Controls.Add(text);
        int x = 0, y = 0, moves = 0;
        var tiles = new Button[5,4];
        Action paint = () => {
            for (int i = 0; i < 5; i++) for (int j = 0; j < 4; j++) {
                tiles[i,j].BackColor = (i == x && j == y) ? Color.Orange : (i == 4 && j == 3) ? Color.LightGreen : Color.LightSteelBlue;
                tiles[i,j].Text = (i == x && j == y) ? "YOU" : (i == 4 && j == 3) ? "GOAL" : "";
            }
            text.Text = "TEST_ONLY | moves: " + moves + " | " + ((x == 4 && y == 3) ? "Puzzle complete! Press R to restart." : "Arrow keys or mouse. Reach GOAL.");
        };
        Action<int,int> move = (nx,ny) => {
            if (nx < 0 || nx >= 5 || ny < 0 || ny >= 4 || Math.Abs(nx-x)+Math.Abs(ny-y)!=1) return;
            x=nx; y=ny; moves++; SystemSounds.Beep.Play(); paint();
        };
        for(int i=0;i<5;i++) for(int j=0;j<4;j++) {
            int a=i,b=j;
            var tile=new Button { Left=40+i*140,Top=100+j*78,Width=130,Height=70,TabStop=false };
            tile.Click += (s,e) => move(a,b);
            tiles[i,j]=tile; f.Controls.Add(tile);
        }
        f.KeyDown += (s,e) => {
            if(e.KeyCode==Keys.Left)move(x-1,y);
            if(e.KeyCode==Keys.Right)move(x+1,y);
            if(e.KeyCode==Keys.Up)move(x,y-1);
            if(e.KeyCode==Keys.Down)move(x,y+1);
            if(e.KeyCode==Keys.R){x=0;y=0;moves=0;paint();}
            e.Handled=true;
        };
        paint(); Application.Run(f);
    }
}
